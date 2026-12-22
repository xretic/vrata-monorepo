// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { contribute, defineExtension, eventsSubscriberPoint } from '@vrata/extensions';
import { createLogger } from '@vrata/logger';
import { describe, expect, it } from 'vitest';
import { startWorker } from './bootstrap.js';
import type { WorkerRuntime } from './runtime.js';

const quiet = () =>
  createLogger({
    service: 'worker-test',
    level: 'fatal',
    destination: new Writable({
      write: (_c, _e, done) => {
        done();
      },
    }),
  });

describe('startWorker with maintenance (B1.18)', () => {
  it('schedules the jobs, passes the subscribers on and closes in order on stop', async () => {
    const order: string[] = [];
    const scheduled: string[] = [];
    let subscribers = -1;
    const subscriber = defineExtension({
      name: 'test-subscriber',
      version: '1.0.0',
      requires: { entitlements: [] },
      contributes: [
        contribute(eventsSubscriberPoint, {
          name: 'noop',
          handles: ['user.created'],
          handle: () => Promise.resolve(),
        }),
      ],
    });
    const running = await startWorker(
      { port: 0 },
      quiet(),
      { extensions: [subscriber] },
      (registry) => {
        subscribers = registry.resolveAll(eventsSubscriberPoint).length;
        const runtime: WorkerRuntime = {
          jobs: [{ name: 'purge-expired', everyMs: 1_000, run: () => Promise.resolve({}) }],
          ports: {
            queue: () => ({
              upsertJobScheduler: (id: string) => {
                scheduled.push(id);
                return Promise.resolve();
              },
              getJobSchedulers: () => Promise.resolve([]),
              removeJobScheduler: () => Promise.resolve(),
              close: () => {
                order.push('queue');
                return Promise.resolve();
              },
            }),
            worker: () => ({
              close: () => {
                order.push('worker');
                return Promise.resolve();
              },
            }),
          },
          health: [],
          close: () => {
            order.push('connections');
            return Promise.resolve();
          },
        };
        return runtime;
      },
    );
    expect(subscribers).toBe(1);
    expect(scheduled).toEqual(['purge-expired']);
    await running.stop('SIGTERM');
    expect(order).toEqual(['worker', 'queue', 'connections']);
  });
});
