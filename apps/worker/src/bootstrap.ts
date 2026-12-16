// SPDX-License-Identifier: Apache-2.0
// Reusable bootstrap (ADR-0014). Background jobs; one internal listener (:3002) for health and metrics.

import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { workerConfig, loadConfigOrExit, type WorkerConfig } from '@vrata/config';
import {
  createRegistry,
  eventsSubscriberPoint,
  healthContributorPoint,
  type ExtensionRegistry,
  type VrataExtension,
} from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import {
  createServiceApp,
  nodeProcess,
  onceStop,
  runService,
  type ProcessPort,
  type Stoppable,
} from '@vrata/server';
import { otelJobMetrics } from './maintenance/metrics.js';
import { startMaintenance } from './maintenance/queue.js';
import { WorkerModule } from './modules.js';
import { createWorkerRuntime, type WorkerRuntime } from './runtime.js';

const SERVICE = 'worker';

export interface BootstrapOptions {
  /** Fixed in source code at build time (ADR-0014 rule 1). Empty in the open-source build. */
  readonly extensions: readonly VrataExtension[];
}

export interface WorkerApp {
  readonly registry: ExtensionRegistry;
  readonly app: NestFastifyApplication;
}

/** Builds and initialises the application without listening; fails fast on bad extensions. */
export async function createWorkerApp(
  logger: Logger,
  options: BootstrapOptions,
): Promise<WorkerApp> {
  const registry = createRegistry({
    points: [healthContributorPoint, eventsSubscriberPoint],
    extensions: options.extensions,
  });
  const app = await createServiceApp(
    WorkerModule.forRoot(registry.resolveAll(healthContributorPoint)),
    // Internal network only: no reverse proxy in front, so no forwarded headers are trusted.
    { trustedProxyCidrs: [] },
    logger,
  );
  return { registry, app };
}

export interface RunningWorker extends Stoppable {
  readonly service: WorkerApp;
}

/** Starts listening. Port 0 picks a free port (tests). */
export async function startWorker(
  config: Pick<WorkerConfig, 'port'>,
  logger: Logger,
  options: BootstrapOptions,
  /** Database and Valkey wiring (B1.18); without it only health is served (tests). */
  runtime?: (registry: ExtensionRegistry) => WorkerRuntime,
): Promise<RunningWorker> {
  const service = await createWorkerApp(logger, options);
  const wired = runtime?.(service.registry);
  const maintenance =
    wired === undefined
      ? undefined
      : await startMaintenance(wired.jobs, wired.ports, logger, otelJobMetrics());
  await service.app.listen({ port: config.port, host: '0.0.0.0' });
  logger.info(
    {
      port: config.port,
      extensions: service.registry.active,
      license: service.registry.license.state,
    },
    'worker started',
  );
  return {
    service,
    stop: onceStop(logger, SERVICE, async () => {
      // Finish the running job first, then close connections.
      await maintenance?.close();
      await service.app.close();
      await wired?.close();
    }),
  };
}

/** Entry point used by `main.ts`. Returns undefined when the process is exiting. */
export function bootstrapWorker(
  options: BootstrapOptions,
  proc: ProcessPort<Readonly<WorkerConfig>> = nodeProcess(() => loadConfigOrExit(workerConfig)),
): Promise<RunningWorker | undefined> {
  return runService({
    service: SERVICE,
    proc,
    start: (config, logger) =>
      startWorker(config, logger, options, (registry) =>
        createWorkerRuntime(config, registry.resolveAll(eventsSubscriberPoint)),
      ),
  });
}
