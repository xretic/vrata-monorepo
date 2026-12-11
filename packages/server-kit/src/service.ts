// SPDX-License-Identifier: Apache-2.0
// The start and stop sequence every NestJS service shares (ADR-0014 bootstrap pattern): build
// the extension registry, start telemetry, create every listener, listen, and on close drain,
// close the listeners in reverse order and flush telemetry. Each service keeps its own
// composition root (bootstrap.ts) that says which listeners exist and what they serve.

import type { DynamicModule, Type } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  createRegistry,
  ExtensionBootstrapError,
  healthContributorPoint,
  licenseStatePoint,
  type ExtensionRegistry,
  type VrataExtension,
} from '@vrata/extensions';
import { startTelemetry, type Logger, type Telemetry } from '@vrata/logger';
import { Lifecycle, type ServiceCore } from './core.js';
import { createHttpApp } from './http/http-app.js';
import { createRequestIdGenerator } from './http/request-id.js';
import { createSignalHandler } from './shutdown.js';

export interface ListenerSpec<Name extends string = string> {
  /** Short name for logs: `public` is logged as `public_port`. */
  readonly name: Name;
  readonly module: Type | DynamicModule;
  readonly port: number;
  /** Empty: forwarded headers are never trusted on this listener (SEC-NET-04). */
  readonly trustedProxyCidrs: readonly string[];
  /** Runs after the app is created and before it listens, e.g. to set a global prefix. */
  readonly configure?: (app: NestFastifyApplication) => void;
}

export interface StartServiceOptions<Name extends string = string> {
  /** `idp`, `admin-api` or `worker`; prefixes the lifecycle log messages. */
  readonly service: string;
  /** Fixed at build time (ADR-0014): `[]` for the open-source build. */
  readonly extensions: readonly VrataExtension[];
  readonly logger: Logger;
  readonly otlpEndpoint: string | undefined;
  /** Listeners in start order; they close in reverse order. */
  readonly listeners: (core: ServiceCore) => readonly ListenerSpec<Name>[];
  /** Install SIGTERM/SIGINT handlers that call close(). Tests pass false. */
  readonly handleSignals: boolean;
}

export interface RunningService<Name extends string = string> {
  readonly core: ServiceCore;
  /** By listener name. */
  readonly apps: Readonly<Record<Name, NestFastifyApplication>>;
  /** Graceful shutdown: draining, listeners in reverse start order, telemetry. Idempotent. */
  close(): Promise<void>;
}

/** Under Docker's default 10 s stop timeout, so a stuck shutdown still exits on our terms. */
const SHUTDOWN_TIMEOUT_MS = 8_000;
/**
 * Every listener binds all interfaces: inside a container that is the only way to be reachable
 * from other containers. Internal listeners stay off the edge because Caddy never routes to
 * them and compose never publishes their ports (SEC-NET-02); they must not rely on the bind
 * address for access control.
 */
const LISTEN_HOST = '0.0.0.0';

export async function startService<Name extends string>(
  options: StartServiceOptions<Name>,
): Promise<RunningService<Name>> {
  const { service, logger } = options;
  // Fails fast, before any port opens or exporter starts (ADR-0014).
  const registry = buildRegistry(options.extensions, logger);
  const telemetry = startServiceTelemetry(options, logger);
  const core: ServiceCore = { logger, registry, lifecycle: new Lifecycle(), telemetry };
  // One sequence for every listener of the process, so their request IDs never collide.
  const nextRequestId = createRequestIdGenerator();
  const started: NestFastifyApplication[] = [];

  try {
    const specs = options.listeners(core);
    const created: { readonly spec: ListenerSpec<Name>; readonly app: NestFastifyApplication }[] =
      [];
    for (const spec of specs) {
      const app = await createHttpApp(spec.module, {
        logger,
        trustedProxyCidrs: spec.trustedProxyCidrs,
        nextRequestId,
      });
      started.push(app);
      spec.configure?.(app);
      created.push({ spec, app });
    }
    const ports: Record<string, number | undefined> = {};
    for (const { spec, app } of created) {
      await app.listen(spec.port, LISTEN_HOST);
      ports[`${spec.name}_port`] = portOf(app);
    }
    logger.info({ ...ports, license: registry.license.state }, `${service} listening`);

    // Every name maps to its app: the entries come from the same list of specs.
    const byName = Object.fromEntries(created.map(({ spec, app }) => [spec.name, app])) as Record<
      Name,
      NestFastifyApplication
    >;
    const running = createRunningService(service, core, byName, [...started]);
    if (options.handleSignals) installSignalHandlers(service, running, logger);
    return running;
  } catch (error) {
    logger.fatal({ err: error }, `${service} failed to start`);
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
function startServiceTelemetry(options: StartServiceOptions, logger: Logger): Telemetry {
  try {
    return startTelemetry({
      service: options.service,
      otlpEndpoint: options.otlpEndpoint,
      logger,
    });
  } catch (error) {
    logger.fatal({ err: error }, `${options.service} failed to start`);
    throw error;
  }
}

function createRunningService<Name extends string>(
  service: string,
  core: ServiceCore,
  apps: Readonly<Record<Name, NestFastifyApplication>>,
  startOrder: readonly NestFastifyApplication[],
): RunningService<Name> {
  let closing: Promise<void> | undefined;
  const close = () => {
    closing ??= (async () => {
      // A probe that arrives while the listeners close sees 503 from /readyz.
      core.lifecycle.startDraining();
      // Reverse start order: the public listener of the idp closes before its internal one.
      // Every step runs even if an earlier one fails, so telemetry is always flushed; the
      // first failure is the one reported.
      const failures: unknown[] = [];
      for (const app of [...startOrder].reverse()) {
        await app.close().catch((error: unknown) => failures.push(error));
      }
      await core.telemetry.shutdown().catch((error: unknown) => failures.push(error));
      if (failures.length > 0) throw failures[0];
      core.logger.info(`${service} stopped`);
    })();
    return closing;
  };
  return { core, apps, close };
}

function installSignalHandlers(service: string, running: RunningService, logger: Logger): void {
  const onSignal = createSignalHandler(running, logger, {
    service,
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
