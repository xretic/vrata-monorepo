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
  close(): Promise<void>;
}
interface WorkerPort {
  close(): Promise<void>;
}
export type Processor = (job: Pick<Job, 'id' | 'name'>, signal?: AbortSignal) => Promise<unknown>;

export interface MaintenancePorts {
  queue(): QueuePort;
  worker(processor: Processor): WorkerPort;
}

export function bullmqPorts(connection: Redis): MaintenancePorts {
  return {
    queue: () => new Queue(MAINTENANCE_QUEUE, { connection, prefix: QUEUE_PREFIX }),
    worker: (processor) =>
      new Worker(MAINTENANCE_QUEUE, (job, _token, signal) => processor(job, signal), {
        connection,
        prefix: QUEUE_PREFIX,
        // Jobs are cheap; one at a time per replica keeps database load predictable.
        concurrency: 1,
      }),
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
  clock: () => number = () => performance.now(),
): Processor {
  const byName = new Map(jobs.map((job) => [job.name, job]));
  return async (job, signal) => {
    const definition = byName.get(job.name);
    // A scheduler left over from another version: fail the job, keep the worker running.
    if (definition === undefined) throw new Error(`unknown maintenance job ${job.name}`);
    const started = clock();
    try {
      const counts = await definition.run(signal ?? new AbortController().signal);
      metrics.run(job.name, 'success', clock() - started);
      metrics.items(job.name, counts);
      logger.debug({ job: job.name, jobId: job.id, counts }, 'maintenance job done');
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
  const worker = ports.worker(maintenanceProcessor(jobs, logger, metrics));
  logger.info({ jobs: jobs.map((job) => job.name) }, 'maintenance scheduled');
  return {
    close: async () => {
      await worker.close();
      await queue.close();
    },
  };
}
