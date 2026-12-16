// SPDX-License-Identifier: Apache-2.0
// Reusable bootstrap (ADR-0014). Internal management API on one listener (:3001), routes under `/v1`.

import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { adminApiConfig, loadConfigOrExit, type AdminApiConfig } from '@vrata/config';
import {
  createRegistry,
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
import type { AdminAuthDeps } from './auth/admin.guard.js';
import { createAdminAuth, type AdminAuthRuntime } from './auth/runtime.js';
import { AdminApiModule } from './modules.js';

const SERVICE = 'admin-api';

export interface BootstrapOptions {
  /** Fixed in source code at build time (ADR-0014 rule 1). Empty in the open-source build. */
  readonly extensions: readonly VrataExtension[];
}

export interface AdminApiApp {
  readonly registry: ExtensionRegistry;
  readonly app: NestFastifyApplication;
}

/** Builds and initialises the application without listening; fails fast on bad extensions. */
export async function createAdminApiApp(
  logger: Logger,
  options: BootstrapOptions,
  /** The /v1 API exists only with its guard's dependencies (B1.19). */
  auth?: AdminAuthDeps,
): Promise<AdminApiApp> {
  const registry = createRegistry({
    points: [healthContributorPoint],
    extensions: options.extensions,
  });
  const app = await createServiceApp(
    AdminApiModule.forRoot(registry.resolveAll(healthContributorPoint), auth),
    // Internal network only: no reverse proxy in front, so no forwarded headers are trusted.
    { trustedProxyCidrs: [], routePrefix: 'v1' },
    logger,
  );
  return { registry, app };
}

export interface RunningAdminApi extends Stoppable {
  readonly service: AdminApiApp;
}

/** Starts listening. Port 0 picks a free port (tests). */
export async function startAdminApi(
  config: Pick<AdminApiConfig, 'port'>,
  logger: Logger,
  options: BootstrapOptions,
  auth?: AdminAuthRuntime,
): Promise<RunningAdminApi> {
  const service = await createAdminApiApp(logger, options, auth?.auth);
  await service.app.listen({ port: config.port, host: '0.0.0.0' });
  logger.info(
    {
      port: config.port,
      extensions: service.registry.active,
      license: service.registry.license.state,
    },
    'admin-api started',
  );
  return {
    service,
    stop: onceStop(logger, SERVICE, async () => {
      await service.app.close();
      await auth?.close();
    }),
  };
}

/** Entry point used by `main.ts`. Returns undefined when the process is exiting. */
export function bootstrapAdminApi(
  options: BootstrapOptions,
  proc: ProcessPort<Readonly<AdminApiConfig>> = nodeProcess(() => loadConfigOrExit(adminApiConfig)),
): Promise<RunningAdminApi | undefined> {
  return runService({
    service: SERVICE,
    proc,
    start: (config, logger) => startAdminApi(config, logger, options, createAdminAuth(config)),
  });
}
