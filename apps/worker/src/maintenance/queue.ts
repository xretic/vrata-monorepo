// SPDX-License-Identifier: Apache-2.0
// BullMQ wiring of the `maintenance` queue (B1.18). Every job has a job scheduler with a stable
// id, so however many worker replicas start, each tick creates one job and one worker runs it.
// Keys live under `vrata:bull` (the Valkey ACL allows `vrata:*` only). Job data is empty.

import { Queue, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from '@vrata/logger';
import type { ScheduledJob } from './jobs.js';
import type { JobMetrics } from './metrics.js';

const MAINTENANCE_QUEUE = 'maintenance';
const QUEUE_PREFIX = 'vrata:bull';

/** The parts of BullMQ used here; tests replace them. */
export interface QueuePort {
  upsertJobScheduler(
    id: string,
    repeat: { every: number },
    template: { name: string; data: Record<string, never>; opts: Record<string, unknown> },
  ): Promise<unknown>;
  /** The job schedulers stored in Valkey, also those of older versions. */
  getJobSchedulers(): Promise<readonly { readonly key: string }[]>;
  removeJobScheduler(id: string): Promise<unknown>;
  close(): Promise<void>;
}
interface WorkerPort {
  close(): Promise<void>;
}
export type Processor = (job: Pick<Job, 'id' | 'name'>) => Promise<unknown>;

export interface MaintenancePorts {
  queue(): QueuePort;
  worker(processor: Processor): WorkerPort;
}

export function bullmqPorts(connection: Redis, logger: Logger): MaintenancePorts {
  // Without an 'error' listener BullMQ prints to stderr, outside the redacting logger.
  const report = (error: Error): void => {
    logger.error({ err: error }, 'maintenance queue error');
  };
  return {
    queue: () => {
      const queue = new Queue(MAINTENANCE_QUEUE, { connection, prefix: QUEUE_PREFIX });
      queue.on('error', report);
      return queue;
    },
    worker: (processor) => {
      const worker = new Worker(MAINTENANCE_QUEUE, (job) => processor(job), {
        connection,
        prefix: QUEUE_PREFIX,
        // Jobs are cheap; one at a time per replica keeps database load predictable.
        concurrency: 1,
      });
      worker.on('error', report);
      return worker;
    },
  };
}

export interface RunningMaintenance {
  close(): Promise<void>;
}

/** Builds the processor: runs the named job, records metrics, logs counts (never data). */
export function maintenanceProcessor(
  jobs: readonly ScheduledJob[],
  logger: Logger,
  metrics: JobMetrics,
  stopping: AbortSignal,
  clock: () => number = () => performance.now(),
): Processor {
  const byName = new Map(jobs.map((job) => [job.name, job]));
  return async (job) => {
    const definition = byName.get(job.name);
    // A scheduler left over from another version: fail the job, keep the worker running.
    if (definition === undefined) throw new Error(`unknown maintenance job ${job.name}`);
    const started = clock();
    try {
      const counts = await definition.run(stopping);
      metrics.run(job.name, 'success', clock() - started);
      metrics.items(job.name, counts);
      const line = { job: job.name, jobId: job.id, counts };
      // The run succeeded, but some items did not. A dead event is never tried again, so somebody
      // has to look at it.
      if ((counts['dead'] ?? 0) > 0) logger.error(line, 'maintenance job gave up on items');
      else if ((counts['failed'] ?? 0) > 0) logger.warn(line, 'maintenance job had failures');
      else logger.debug(line, 'maintenance job done');
      return counts;
    } catch (error) {
      metrics.run(job.name, 'failure', clock() - started);
      logger.error({ job: job.name, jobId: job.id, err: error }, 'maintenance job failed');
      throw error;
    }
  };
}

export async function startMaintenance(
  jobs: readonly ScheduledJob[],
  ports: MaintenancePorts,
  logger: Logger,
  metrics: JobMetrics,
): Promise<RunningMaintenance> {
  const queue = ports.queue();
  // Schedulers outlive the version that created them: one whose job is gone (renamed, or the relay
  // of a build that had subscribers) would fail on every tick forever.
  const wanted = new Set(jobs.map((job) => job.name));
  for (const { key } of await queue.getJobSchedulers()) {
    if (!wanted.has(key)) await queue.removeJobScheduler(key);
  }
  for (const job of jobs) {
    await queue.upsertJobScheduler(
      job.name,
      { every: job.everyMs },
      {
        name: job.name,
        data: {},
        // A failed run is simply retried at the next tick; keep only a little history.
        opts: { attempts: 1, removeOnComplete: true, removeOnFail: 100 },
      },
    );
  }
  const stopping = new AbortController();
  const worker = ports.worker(maintenanceProcessor(jobs, logger, metrics, stopping.signal));
  logger.info({ jobs: jobs.map((job) => job.name) }, 'maintenance scheduled');
  return {
    close: async () => {
      stopping.abort();
      await worker.close();
      await queue.close();
    },
  };
}
