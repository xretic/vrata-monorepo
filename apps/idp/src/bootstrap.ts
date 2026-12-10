// SPDX-License-Identifier: Apache-2.0
// Composition root of the idp (ADR-0014). The open-source entry point (main.ts) and enterprise
// entry points (ee/apps/idp, Phase 4) call bootstrapIdp with a fixed list of extensions; nothing
// is ever loaded from a path, a URL or an environment variable.

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { idpConfig, loadConfigOrExit, type IdpConfig } from '@vrata/config';
import {
  createRegistry,
  ExtensionBootstrapError,
  healthContributorPoint,
  licenseStatePoint,
  type ExtensionRegistry,
  type VrataExtension,
} from '@vrata/extensions';
import { createLogger, startTelemetry, type Logger, type Telemetry } from '@vrata/logger';
import { Lifecycle, type CoreServices } from './core/core.js';
import { createHttpApp } from './http/http-app.js';
import { createRequestIdGenerator } from './http/request-id.js';
import { InternalModule } from './internal/internal.module.js';
import { PublicModule } from './public/public.module.js';
import { createSignalHandler } from './shutdown.js';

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

/** Under Docker's default 10 s stop timeout, so a stuck shutdown still exits on our terms. */
const SHUTDOWN_TIMEOUT_MS = 8_000;
/** Both listeners bind all interfaces; Docker networks keep INTERNAL_PORT off the edge. */
const LISTEN_HOST = '0.0.0.0';

export async function bootstrapIdp(options: BootstrapOptions): Promise<IdpServer> {
  const config = options.config ?? loadConfigOrExit(idpConfig);
  const logger = options.logger ?? createLogger({ service: 'idp', level: config.logLevel });

  // Fails fast, before any port opens or exporter starts (ADR-0014).
  const registry = buildRegistry(options.extensions, logger);
  const telemetry = startIdpTelemetry(config, logger);
  const core: CoreServices = { config, logger, registry, lifecycle: new Lifecycle(), telemetry };
  const http = {
    logger,
    trustedProxyCidrs: config.trustedProxyCidrs,
    // One sequence for both listeners, so their IDs never collide.
    nextRequestId: createRequestIdGenerator(),
  };
  const started: NestFastifyApplication[] = [];

  try {
    const internalApp = await createHttpApp(InternalModule.forRoot(core), http);
    started.push(internalApp);
    const publicApp = await createHttpApp(PublicModule.forRoot(core), http);
    started.push(publicApp);

    await internalApp.listen(config.listeners.internal, LISTEN_HOST);
    await publicApp.listen(config.listeners.public, LISTEN_HOST);
    logger.info(
      {
        public_port: portOf(publicApp),
        internal_port: portOf(internalApp),
        license: registry.license.state,
      },
      'idp listening',
    );

    const server = createServer(core, publicApp, internalApp, () => telemetry.shutdown());
    if (options.handleSignals !== false) handleSignals(server, logger);
    return server;
  } catch (error) {
    logger.fatal({ err: error }, 'idp failed to start');
    // Settled, so a failing cleanup step can never replace the error that stopped the start.
    await Promise.allSettled(started.map((app) => app.close()));
    await Promise.allSettled([telemetry.shutdown()]);
    throw error;
  }
}

function buildRegistry(extensions: readonly VrataExtension[], logger: Logger): ExtensionRegistry {
  try {
    return createRegistry({ points: [licenseStatePoint, healthContributorPoint], extensions });
  } catch (error) {
    if (error instanceof ExtensionBootstrapError) {
      logger.fatal({ problems: error.problems }, 'extension bootstrap failed');
    }
    throw error;
  }
}

/** Throws if OpenTelemetry is already registered in the process; main.ts relies on this log. */
function startIdpTelemetry(config: IdpConfig, logger: Logger): Telemetry {
  try {
    return startTelemetry({ service: 'idp', otlpEndpoint: config.otlpEndpoint, logger });
  } catch (error) {
    logger.fatal({ err: error }, 'idp failed to start');
    throw error;
  }
}

function createServer(
  core: CoreServices,
  publicApp: NestFastifyApplication,
  internalApp: NestFastifyApplication,
  shutdownTelemetry: () => Promise<void>,
): IdpServer {
  let closing: Promise<void> | undefined;
  const close = () => {
    closing ??= (async () => {
      // A probe that arrives while the listeners close sees 503 from /readyz.
      core.lifecycle.startDraining();
      // Public first, so user traffic stops before the internal listener. Each later step runs
      // even if an earlier one fails, so telemetry is always flushed.
      try {
        await publicApp.close();
      } finally {
        try {
          await internalApp.close();
        } finally {
          await shutdownTelemetry();
        }
      }
      core.logger.info('idp stopped');
    })();
    return closing;
  };
  return { publicApp, internalApp, close };
}

function handleSignals(server: IdpServer, logger: Logger): void {
  const onSignal = createSignalHandler(server, logger, {
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
    exit: (code) => process.exit(code),
  });
  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);
}

function portOf(app: NestFastifyApplication): number | undefined {
  const address = app.getHttpServer().address();
  return typeof address === 'object' && address !== null ? address.port : undefined;
}
