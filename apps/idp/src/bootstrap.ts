// SPDX-License-Identifier: Apache-2.0
// Reusable bootstrap (ADR-0014): the open-source `main.ts` and enterprise entry points call
// `bootstrapIdp` with their fixed extension list. Two listeners: public (:3000) and internal
// (:3010); health, readiness and metrics exist only on the internal one (SEC-NET-02).

import 'reflect-metadata';
import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { idpConfig, loadConfigOrExit, type IdpConfig } from '@vrata/config';
import {
  createRegistry,
  healthContributorPoint,
  type ExtensionRegistry,
  type VrataExtension,
} from '@vrata/extensions';
import {
  createLogger,
  startTelemetry,
  type Logger,
  type LoggerOptions,
  type Telemetry,
} from '@vrata/logger';
import { PublicErrorFilter } from './http/exception.filter.js';
import { NestPinoLogger } from './http/nest-logger.js';
import { applyHttpSecurity } from './http/security.js';
import { InternalModule, PublicModule } from './modules.js';

const SERVICE = 'idp';
/** Upper bound for a graceful shutdown before the process exits anyway. */
const SHUTDOWN_TIMEOUT_MS = 10_000;
/** Request bodies on the idp are small JSON documents and form posts. */
const BODY_LIMIT_BYTES = 64 * 1024;

export interface BootstrapOptions {
  /** Fixed in source code at build time (ADR-0014 rule 1). Empty in the open-source build. */
  readonly extensions: readonly VrataExtension[];
}

/** What `createIdpApps` needs from the configuration; tests pass just this. */
export type IdpAppsConfig = Pick<IdpConfig, 'trustedProxyCidrs'>;

export interface IdpApps {
  readonly registry: ExtensionRegistry;
  readonly publicApp: NestFastifyApplication;
  readonly internalApp: NestFastifyApplication;
  /** Closes the public listener first (stop taking traffic), then the internal one. */
  close(): Promise<void>;
}

/**
 * Builds and initialises both applications without listening. Throws `ExtensionBootstrapError`
 * when the extension list does not fit this build (fail fast, ADR-0014).
 */
export async function createIdpApps(
  config: IdpAppsConfig,
  logger: Logger,
  options: BootstrapOptions,
): Promise<IdpApps> {
  const registry = createRegistry({
    points: [healthContributorPoint],
    extensions: options.extensions,
  });

  const publicApp = await createApp(PublicModule, config, logger);
  const internalApp = await createApp(
    InternalModule.forRoot(registry.resolveAll(healthContributorPoint)),
    config,
    logger,
  );

  return {
    registry,
    publicApp,
    internalApp,
    async close() {
      await publicApp.close();
      await internalApp.close();
    },
  };
}

/** One Nest application with the shared hardening and error filter. */
export async function createApp(
  module: Parameters<typeof NestFactory.create>[0],
  config: IdpAppsConfig,
  logger: Logger,
): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    // Forwarded headers only from the reverse proxy network (SEC-NET-04); none by default.
    trustProxy: config.trustedProxyCidrs.length > 0 ? [...config.trustedProxyCidrs] : false,
    bodyLimit: BODY_LIMIT_BYTES,
    // Requests are logged once, by the onResponse hook, through the redacting logger.
    logger: false,
    // Answer 503 to new requests while closing (graceful shutdown).
    return503OnClosing: true,
  });
  // Framework logs go through the redacting JSON logger (SEC-DATA-03). Set globally rather than
  // per app: Nest types its per-app options as a class instance, which lint rightly refuses to
  // fake. An invalid module graph still stops the process (Nest's default abortOnError).
  NestLogger.overrideLogger(new NestPinoLogger(logger));
  const app = await NestFactory.create<NestFastifyApplication>(module, adapter);
  app.useGlobalFilters(new PublicErrorFilter(logger));
  await applyHttpSecurity(app, logger);
  await app.init();
  return app;
}

export type IdpStartConfig = IdpAppsConfig & Pick<IdpConfig, 'listeners'>;

export interface RunningIdp {
  readonly apps: IdpApps;
  /** Graceful stop: the public listener first, then the internal one. Idempotent. */
  stop(signal: NodeJS.Signals): Promise<void>;
}

/** Builds both applications and starts listening. Port 0 picks a free port (tests). */
export async function startIdp(
  config: IdpStartConfig,
  logger: Logger,
  options: BootstrapOptions,
): Promise<RunningIdp> {
  const apps = await createIdpApps(config, logger, options);
  await apps.internalApp.listen({ port: config.listeners.internal, host: '0.0.0.0' });
  await apps.publicApp.listen({ port: config.listeners.public, host: '0.0.0.0' });
  logger.info(
    {
      public_port: config.listeners.public,
      internal_port: config.listeners.internal,
      extensions: apps.registry.active,
      license: apps.registry.license.state,
    },
    'idp started',
  );

  let stopping: Promise<void> | undefined;
  return {
    apps,
    stop(signal) {
      if (stopping === undefined) {
        logger.info({ signal }, 'idp shutting down');
        stopping = apps.close();
      }
      return stopping;
    },
  };
}

/** The parts of `process` that bootstrap uses; injected so tests never exit or read real files. */
export interface ProcessPort {
  /**
   * Loads and validates the idp configuration. On invalid configuration it reports the problems
   * (variable names only) and returns undefined; the real one exits with status 1 itself.
   */
  loadConfig(): Readonly<IdpConfig> | undefined;
  exit(code: number): void;
  setExitCode(code: number): void;
  onceSignal(signal: NodeJS.Signals, handler: (signal: NodeJS.Signals) => void): void;
  /** Log destination; stdout when undefined. */
  readonly logDestination?: LoggerOptions['destination'];
}

const nodeProcess: ProcessPort = {
  // The only reader of process.env is @vrata/config (lint rule).
  loadConfig: () => loadConfigOrExit(idpConfig),
  exit: (code) => {
    process.exit(code);
  },
  setExitCode: (code) => {
    process.exitCode = code;
  },
  onceSignal: (signal, handler) => {
    process.once(signal, handler);
  },
};

/**
 * Entry point used by `main.ts`: config, logging, telemetry, listeners and signal handling.
 * Returns undefined when the process is exiting because the idp could not start.
 */
export async function bootstrapIdp(
  options: BootstrapOptions,
  proc: ProcessPort = nodeProcess,
): Promise<RunningIdp | undefined> {
  const config = proc.loadConfig();
  if (config === undefined) {
    proc.exit(1);
    return undefined;
  }
  const logger = createLogger({
    service: SERVICE,
    level: config.logLevel,
    ...(proc.logDestination === undefined ? {} : { destination: proc.logDestination }),
  });
  const telemetry = startTelemetry({ service: SERVICE, otlpEndpoint: config.otlpEndpoint });

  let running: RunningIdp;
  try {
    running = await startIdp(config, logger, options);
  } catch (error: unknown) {
    // Logged through the redacting logger, never printed raw (SEC-DATA-03).
    logger.fatal({ err: error }, 'idp failed to start');
    await telemetry.shutdown();
    proc.exit(1);
    return undefined;
  }

  installShutdown(running, telemetry, logger, proc);
  return running;
}

/** SIGTERM/SIGINT: stop listeners, flush telemetry; exit anyway after SHUTDOWN_TIMEOUT_MS. */
export function installShutdown(
  running: Pick<RunningIdp, 'stop'>,
  telemetry: Telemetry,
  logger: Logger,
  proc: ProcessPort,
  timeoutMs: number = SHUTDOWN_TIMEOUT_MS,
): void {
  const onSignal = (signal: NodeJS.Signals): void => {
    const force = setTimeout(() => {
      logger.error('graceful shutdown timed out');
      proc.exit(1);
    }, timeoutMs);
    force.unref();
    running
      .stop(signal)
      .then(() => telemetry.shutdown())
      .then(
        () => {
          clearTimeout(force);
          proc.setExitCode(0);
        },
        (error: unknown) => {
          clearTimeout(force);
          logger.error({ err: error }, 'shutdown failed');
          proc.setExitCode(1);
        },
      );
  };
  proc.onceSignal('SIGTERM', onSignal);
  proc.onceSignal('SIGINT', onSignal);
}
