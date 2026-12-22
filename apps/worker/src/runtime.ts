// SPDX-License-Identifier: Apache-2.0
// Production wiring of the worker (B1.18): the vrata_worker database pool, the Valkey connection
// for BullMQ, and the maintenance jobs over @vrata/db.

import type { WorkerConfig } from '@vrata/config';
import {
  createDatabase,
  purgeExpired,
  relayOnce,
  RELAY_DEFAULTS,
  rotateAllSigningKeys,
} from '@vrata/db';
import type { EventSubscriber, HealthContributor } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import { dependencyCheck } from '@vrata/server';
import { Redis } from 'ioredis';
import { maintenanceJobs, type ScheduledJob } from './maintenance/jobs.js';
import { bullmqPorts, type MaintenancePorts } from './maintenance/queue.js';

export interface WorkerRuntime {
  readonly jobs: readonly ScheduledJob[];
  readonly ports: MaintenancePorts;
  /** Core readiness checks: database and Valkey. */
  readonly health: readonly HealthContributor[];
  close(): Promise<void>;
}

export function createWorkerRuntime(
  config: Pick<WorkerConfig, 'database' | 'valkey'>,
  subscribers: readonly EventSubscriber[],
  logger: Logger,
): WorkerRuntime {
  const database = createDatabase(config.database, {
    applicationName: 'vrata-worker',
    onConnectionError: (error) => {
      logger.warn({ err: error }, 'database connection lost');
    },
  });
  const { db } = database;
  const connection = new Redis(config.valkey.url, {
    username: config.valkey.user,
    password: config.valkey.password.reveal(),
    // Required by BullMQ workers: blocking commands must not give up.
    maxRetriesPerRequest: null,
  });
  // Without a listener ioredis prints to stderr, outside the redacting logger.
  connection.on('error', (error: Error) => {
    logger.warn({ err: error }, 'valkey connection error');
  });
  return {
    jobs: maintenanceJobs({
      relay: (signal) => relayOnce(db, subscribers, { signal }),
      purge: () => purgeExpired(db),
      rotateKeys: () => rotateAllSigningKeys(db),
      hasSubscribers: subscribers.length > 0,
      relayBatchSize: RELAY_DEFAULTS.batchSize,
    }),
    ports: bullmqPorts(connection, logger),
    health: [
      dependencyCheck('database', () => database.ping()),
      // Not a command: with `maxRetriesPerRequest: null` it would queue until Valkey is back.
      dependencyCheck('valkey', () =>
        connection.status === 'ready'
          ? Promise.resolve()
          : Promise.reject(new Error('valkey is not connected')),
      ),
    ],
    close: async () => {
      connection.disconnect();
      await database.close();
    },
  };
}
