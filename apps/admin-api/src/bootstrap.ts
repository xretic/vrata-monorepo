// SPDX-License-Identifier: Apache-2.0
// Composition root of the admin-api (ADR-0014). The open-source entry point (main.ts) and
// enterprise entry points (ee/apps/admin-api, Phase 4) call bootstrapAdminApi with a fixed list
// of extensions; nothing is ever loaded from a path, a URL or an environment variable.

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { adminApiConfig, loadConfigOrExit, type AdminApiConfig } from '@vrata/config';
import type { VrataExtension } from '@vrata/extensions';
import { createLogger, type Logger } from '@vrata/logger';
import { startService } from '@vrata/server-kit';
import { AdminApiModule, configureAdminApiApp } from './app.module.js';

export interface BootstrapOptions {
  /** Fixed at build time: `[]` for the open-source build. */
  readonly extensions: readonly VrataExtension[];
  /** Defaults to the validated environment (`loadConfigOrExit(adminApiConfig)`). */
  readonly config?: AdminApiConfig;
  /** Defaults to a JSON logger on stdout. */
  readonly logger?: Logger;
  /** Install SIGTERM/SIGINT handlers that call close(). Default true; tests pass false. */
  readonly handleSignals?: boolean;
}

export interface AdminApiServer {
  readonly app: NestFastifyApplication;
  /** Graceful shutdown: draining, listener, telemetry. Idempotent. */
  close(): Promise<void>;
}

export async function bootstrapAdminApi(options: BootstrapOptions): Promise<AdminApiServer> {
  const config = options.config ?? loadConfigOrExit(adminApiConfig);
  const logger = options.logger ?? createLogger({ service: 'admin-api', level: config.logLevel });

  const running = await startService({
    service: 'admin-api',
    extensions: options.extensions,
    logger,
    otlpEndpoint: config.otlpEndpoint,
    handleSignals: options.handleSignals !== false,
    listeners: (core) => [
      {
        name: 'internal',
        module: AdminApiModule.forRoot(core),
        port: config.port,
        // The console calls the admin-api directly over the internal network; no proxy ever
        // forwards to it, so forwarded headers are never trusted (SEC-NET-04).
        trustedProxyCidrs: [],
        configure: configureAdminApiApp,
      },
    ],
  });
  return { app: running.apps.internal, close: () => running.close() };
}
