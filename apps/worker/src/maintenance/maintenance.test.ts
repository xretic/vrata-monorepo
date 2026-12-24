// SPDX-License-Identifier: Apache-2.0
// B1.18: maintenance jobs, the BullMQ processor and scheduling, without Valkey (ports faked).
import { Writable } from 'node:stream';
import { createLogger } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import { maintenanceJobs, SCHEDULE, type MaintenanceDeps } from './jobs.js';
import { otelJobMetrics, type JobMetrics } from './metrics.js';
import { maintenanceProcessor, startMaintenance, type Processor, type QueuePort } from './queue.js';

function logger() {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString('utf8'));
      done();
    },
  });
  return {
    logger: createLogger({ service: 'worker-test', level: 'debug', destination }),
    text: () => chunks.join(''),
  };
}

function deps(overrides: Partial<MaintenanceDeps> = {}): MaintenanceDeps {
  return {
    relay: () => Promise.resolve({ dispatched: 0, failed: 0, dead: 0 }),
    purge: () => Promise.resolve({ oidcPayloads: 3, emailTokens: 1, domainEvents: 0 }),
    rotateKeys: () => Promise.resolve([{ actions: ['a', 'b'] }, { actions: [] }]),
    hasSubscribers: true,
    relayBatchSize: 10,
    ...overrides,
  };
}

function recordingMetrics() {
  const runs: [string, string][] = [];
  const items: [string, Readonly<Record<string, number>>][] = [];
  const metrics: JobMetrics = {
    run: (job, outcome) => runs.push([job, outcome]),
    items: (job, counts) => items.push([job, counts]),
  };
  return { metrics, runs, items };
}

const signal = new AbortController().signal;

describe('maintenanceJobs', () => {
  it('schedules relay, purge and key rotation with stable names', () => {
    expect(maintenanceJobs(deps()).map((job) => [job.name, job.everyMs])).toEqual([
      ['outbox-relay', SCHEDULE['outbox-relay']],
      ['purge-expired', 15 * 60_000],
      ['rotate-signing-keys', 60 * 60_000],
    ]);
  });

  it('runs no relay without subscribers, so no event is marked dispatched unhandled', () => {
    expect(maintenanceJobs(deps({ hasSubscribers: false })).map((job) => job.name)).toEqual([
      'purge-expired',
      'rotate-signing-keys',
    ]);
  });

  it('ends a relay run after its time budget, so other jobs get their turn', async () => {
    const seen: AbortSignal[] = [];
    const slow = vi.fn(async (signal: AbortSignal) => {
      seen.push(signal);
      await new Promise((done) => setTimeout(done, 40));
      return { dispatched: 0, failed: 10, dead: 0 };
    });
    const [relay] = maintenanceJobs(deps({ relay: slow, relayBudgetMs: 100 }));
    await relay?.run(signal);
    expect(slow.mock.calls.length).toBeLessThan(20);
    // relayOnce gets the same signal, so a pass ends in the middle of its batch too.
    expect(seen[0]?.aborted).toBe(true);
    expect(signal.aborted).toBe(false);
  });

  it('relays while batches are full, up to a bound', async () => {
    const full = vi.fn(() => Promise.resolve({ dispatched: 8, failed: 2, dead: 0 }));
    const [relay] = maintenanceJobs(deps({ relay: full }));
    expect(await relay?.run(signal)).toEqual({ dispatched: 160, failed: 40, dead: 0 });
    expect(full).toHaveBeenCalledTimes(20);

    const results = [
      { dispatched: 10, failed: 0, dead: 0 },
      { dispatched: 3, failed: 0, dead: 0 },
    ];
    const draining = vi.fn(() =>
      Promise.resolve(results.shift() ?? { dispatched: 0, failed: 0, dead: 0 }),
    );
    const [again] = maintenanceJobs(deps({ relay: draining }));
    expect(await again?.run(signal)).toEqual({ dispatched: 13, failed: 0, dead: 0 });
    expect(draining).toHaveBeenCalledTimes(2);
  });

  it('starts no further batch once the worker is stopping', async () => {
    const stopping = new AbortController();
    const full = vi.fn(() => {
      stopping.abort();
      return Promise.resolve({ dispatched: 10, failed: 0, dead: 0 });
    });
    const [relay] = maintenanceJobs(deps({ relay: full }));
    expect(await relay?.run(stopping.signal)).toEqual({ dispatched: 10, failed: 0, dead: 0 });
    expect(full).toHaveBeenCalledOnce();
  });

  it('reports purge and rotation counts', async () => {
    const [, purge, rotate] = maintenanceJobs(deps());
    expect(await purge?.run(signal)).toEqual({ oidcPayloads: 3, emailTokens: 1, domainEvents: 0 });
    expect(await rotate?.run(signal)).toEqual({ realms: 2, actions: 2 });
  });
});

describe('maintenanceProcessor', () => {
  it('runs the named job, records metrics and logs counts only', async () => {
    const log = logger();
    const { metrics, runs, items } = recordingMetrics();
    const process = maintenanceProcessor(maintenanceJobs(deps()), log.logger, metrics, signal);
    expect(await process({ id: '1', name: 'purge-expired' })).toEqual({
      oidcPayloads: 3,
      emailTokens: 1,
      domainEvents: 0,
    });
    expect(runs).toEqual([['purge-expired', 'success']]);
    expect(items).toEqual([
      ['purge-expired', { oidcPayloads: 3, emailTokens: 1, domainEvents: 0 }],
    ]);
    expect(log.text()).toContain('maintenance job done');
  });

  it.each([
    [{ dispatched: 1, failed: 0, dead: 0 }, 'debug', 'maintenance job done'],
    [{ dispatched: 1, failed: 2, dead: 0 }, 'warn', 'maintenance job had failures'],
    [{ dispatched: 1, failed: 2, dead: 1 }, 'error', 'maintenance job gave up on items'],
  ])('reports undelivered events: %j at level %s', async (counts, level, message) => {
    const log = logger();
    const jobs = maintenanceJobs(deps({ relay: () => Promise.resolve(counts) }));
    const process = maintenanceProcessor(jobs, log.logger, recordingMetrics().metrics, signal);
    await process({ id: '1', name: 'outbox-relay' });
    expect(JSON.parse(log.text())).toMatchObject({ level, msg: message, counts });
  });

  it('fails a job that throws or is unknown, and records the failure', async () => {
    const log = logger();
    const { metrics, runs } = recordingMetrics();
    const process = maintenanceProcessor(
      maintenanceJobs(deps({ purge: () => Promise.reject(new Error('db down')) })),
      log.logger,
      metrics,
      signal,
    );
    await expect(process({ id: '2', name: 'purge-expired' })).rejects.toThrow('db down');
    expect(runs).toEqual([['purge-expired', 'failure']]);
    await expect(process({ id: '3', name: 'old-job' })).rejects.toThrow('unknown maintenance job');
    expect(log.text()).toContain('maintenance job failed');
  });
});

describe('startMaintenance', () => {
  it('upserts one scheduler per job with empty data and closes worker before queue', async () => {
    const order: string[] = [];
    const upserts: unknown[][] = [];
    const removed: string[] = [];
    let processor: Processor | undefined;
    const queue: QueuePort = {
      upsertJobScheduler: (...args) => {
        upserts.push(args);
        return Promise.resolve();
      },
      getJobSchedulers: () => Promise.resolve([{ key: 'purge-expired' }, { key: 'old-job' }]),
      removeJobScheduler: (id) => {
        removed.push(id);
        return Promise.resolve();
      },
      close: () => {
        order.push('queue');
        return Promise.resolve();
      },
    };
    const running = await startMaintenance(
      maintenanceJobs(deps({ hasSubscribers: false })),
      {
        queue: () => queue,
        worker: (given) => {
          processor = given;
          return {
            close: () => {
              order.push('worker');
              return Promise.resolve();
            },
          };
        },
      },
      logger().logger,
      recordingMetrics().metrics,
    );
    // Only the scheduler of a job that no longer exists goes.
    expect(removed).toEqual(['old-job']);
    expect(upserts).toEqual([
      [
        'purge-expired',
        { every: 15 * 60_000 },
        {
          name: 'purge-expired',
          data: {},
          opts: { attempts: 1, removeOnComplete: true, removeOnFail: 100 },
        },
      ],
      [
        'rotate-signing-keys',
        { every: 60 * 60_000 },
        {
          name: 'rotate-signing-keys',
          data: {},
          opts: { attempts: 1, removeOnComplete: true, removeOnFail: 100 },
        },
      ],
    ]);
    expect(await processor?.({ id: 'x', name: 'rotate-signing-keys' })).toEqual({
      realms: 2,
      actions: 2,
    });
    await running.close();
    expect(order).toEqual(['worker', 'queue']);
  });
});

describe('stopping', () => {
  it('tells the running job, then waits for it', async () => {
    let processor: Processor | undefined;
    const active: Promise<unknown>[] = [];
    const running = await startMaintenance(
      [
        {
          name: 'long',
          everyMs: 1_000,
          run: (stopping) =>
            new Promise((done) => {
              stopping.addEventListener('abort', () => {
                done({ stopped: 1 });
              });
            }),
        },
      ],
      {
        queue: () => ({
          upsertJobScheduler: () => Promise.resolve(),
          getJobSchedulers: () => Promise.resolve([]),
          removeJobScheduler: () => Promise.resolve(),
          close: () => Promise.resolve(),
        }),
        worker: (given) => {
          processor = given;
          // Like BullMQ: close() resolves when the active job is done.
          return {
            close: async () => {
              await Promise.all(active);
            },
          };
        },
      },
      logger().logger,
      recordingMetrics().metrics,
    );
    if (processor !== undefined) active.push(processor({ id: '1', name: 'long' }));
    await running.close();
    expect(await Promise.all(active)).toEqual([{ stopped: 1 }]);
  });
});

describe('otelJobMetrics', () => {
  it('records through the global meter without throwing (no-op without an exporter)', () => {
    const metrics = otelJobMetrics();
    expect(() => {
      metrics.run('purge-expired', 'success', 12);
      metrics.items('purge-expired', { oidcPayloads: 2, emailTokens: 0 });
    }).not.toThrow();
  });
});
