// SPDX-License-Identifier: Apache-2.0
// Production wiring of the worker: the vrata_worker database pool, the Valkey connection for
// BullMQ, the maintenance jobs over @vrata/db (B1.18) and the e-mails (B1.17).

import type { WorkerConfig } from '@vrata/config';
import {
  createDatabase,
  findMailRecipient,
  mintEmailToken,
  outboxBacklog,
  purgeExpired,
  relayOnce,
  RELAY_DEFAULTS,
  rotateAllSigningKeys,
} from '@vrata/db';
import type { EventSubscriber, HealthContributor } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import { dependencyCheck } from '@vrata/server';
import { Redis } from 'ioredis';
import { valkeyMailLimiter } from './email/limit.js';
import { otelMailMetrics } from './email/metrics.js';
import { emailSubscriber } from './email/subscriber.js';
import { createMailTransport } from './email/transport.js';
import { maintenanceJobs, type ScheduledJob } from './maintenance/jobs.js';
import { observeOutbox } from './maintenance/outbox-metrics.js';
import { bullmqPorts, type MaintenancePorts } from './maintenance/queue.js';

export interface WorkerRuntime {
  readonly jobs: readonly ScheduledJob[];
  readonly ports: MaintenancePorts;
  /** Core readiness checks: database and Valkey. */
  readonly health: readonly HealthContributor[];
  close(): Promise<void>;
}

export function createWorkerRuntime(
  config: Pick<WorkerConfig, 'database' | 'mail' | 'publicAuthUrl' | 'valkey' | 'vrataEnv'>,
  /** From extensions; the e-mails are always there. */
  extensions: readonly EventSubscriber[],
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
  const transport = createMailTransport(config.mail, config.vrataEnv);
  const emails = emailSubscriber({
    transport,
    limiter: valkeyMailLimiter(connection),
    metrics: otelMailMetrics(),
    logger,
    publicAuthUrl: config.publicAuthUrl,
    findRecipient: (realmId, userId) => findMailRecipient(db, realmId, userId),
    mintToken: (realmId, userId, purpose) => mintEmailToken(db, realmId, userId, purpose),
  });
  const subscribers = [emails, ...extensions];
  const stopObserving = observeOutbox(() => outboxBacklog(db), logger);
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
      stopObserving();
      connection.disconnect();
      await Promise.all([transport.close(), database.close()]);
    },
  };
}
