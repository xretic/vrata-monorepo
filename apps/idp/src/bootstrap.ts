// SPDX-License-Identifier: Apache-2.0
// Composition root of the idp (ADR-0014). The open-source entry point (main.ts) and enterprise
// entry points (ee/apps/idp, Phase 4) call bootstrapIdp with a fixed list of extensions; nothing
// is ever loaded from a path, a URL or an environment variable.

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { idpConfig, loadConfigOrExit, type IdpConfig } from '@vrata/config';
import type { VrataExtension } from '@vrata/extensions';
import { createLogger, type Logger } from '@vrata/logger';
import { startService } from '@vrata/server-kit';
import { InternalModule } from './internal/internal.module.js';
import { PublicModule } from './public/public.module.js';

export interface BootstrapOptions {
  /** Fixed at build time: `[]` for the open-source build. */
  readonly extensions: readonly VrataExtension[];
  /** Defaults to the validated environment (`loadConfigOrExit(idpConfig)`). */
  readonly config?: IdpConfig;
  /** Defaults to a JSON logger on stdout. */
  readonly logger?: Logger;
  /** Install SIGTERM/SIGINT handlers that call close(). Default true; tests pass false. */
  readonly handleSignals?: boolean;
}

export interface IdpServer {
  readonly publicApp: NestFastifyApplication;
  readonly internalApp: NestFastifyApplication;
  /** Graceful shutdown: draining, then public listener, internal listener, telemetry. Idempotent. */
  close(): Promise<void>;
}

export async function bootstrapIdp(options: BootstrapOptions): Promise<IdpServer> {
  const config = options.config ?? loadConfigOrExit(idpConfig);
  const logger = options.logger ?? createLogger({ service: 'idp', level: config.logLevel });

  const running = await startService({
    service: 'idp',
    extensions: options.extensions,
    logger,
    otlpEndpoint: config.otlpEndpoint,
    handleSignals: options.handleSignals !== false,
    // Internal first, so the public listener only opens once health and metrics are up; the
    // public one closes first, so user traffic stops before the internal listener.
    listeners: (core) => [
      {
        name: 'internal',
        module: InternalModule.forRoot(core),
        port: config.listeners.internal,
        trustedProxyCidrs: config.trustedProxyCidrs,
      },
      {
        name: 'public',
        module: PublicModule.forRoot(core),
        port: config.listeners.public,
        trustedProxyCidrs: config.trustedProxyCidrs,
      },
    ],
  });
  return {
    publicApp: running.apps.public,
    internalApp: running.apps.internal,
    close: () => running.close(),
  };
}
