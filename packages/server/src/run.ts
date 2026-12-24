// SPDX-License-Identifier: Apache-2.0
// Process lifecycle shared by every service: load config (or exit), logger, telemetry, start,
// and graceful shutdown on SIGTERM/SIGINT with an upper bound.

import {
  createLogger,
  startTelemetry,
  type Logger,
  type LoggerOptions,
  type LogLevel,
  type Telemetry,
} from '@vrata/logger';

/** Upper bound for a graceful shutdown before the process exits anyway. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/** The parts of `process` a service uses; injected so tests never exit or read real files. */
export interface ProcessPort<C> {
  /**
   * Loads and validates the configuration. On invalid configuration it reports the problems
   * (variable names only) and returns undefined; the real one exits with status 1 itself.
   */
  loadConfig(): C | undefined;
  exit(code: number): void;
  setExitCode(code: number): void;
  onceSignal(signal: NodeJS.Signals, handler: (signal: NodeJS.Signals) => void): void;
  /** Calls `handler` for an exception or promise rejection nothing else caught. */
  onCrash(handler: (error: unknown) => void): void;
  /** Log destination; stdout when undefined. */
  readonly logDestination?: LoggerOptions['destination'];
}

/** A port on the real process. `loadConfig` is `() => loadConfigOrExit(spec)` from @vrata/config. */
export function nodeProcess<C>(loadConfig: () => C): ProcessPort<C> {
  return {
    loadConfig,
    exit: (code) => {
      process.exit(code);
    },
    setExitCode: (code) => {
      process.exitCode = code;
    },
    onceSignal: (signal, handler) => {
      process.once(signal, handler);
    },
    // Unhandled rejections arrive here too: Node turns them into uncaught exceptions.
    onCrash: (handler) => {
      process.on('uncaughtException', handler);
    },
  };
}

export interface Stoppable {
  /** Graceful stop. Must be idempotent. */
  stop(signal: NodeJS.Signals): Promise<void>;
}

export interface RunServiceOptions<C extends RuntimeSettings, R extends Stoppable> {
  readonly service: string;
  readonly proc: ProcessPort<C>;
  start(config: C, logger: Logger, telemetry: Telemetry): Promise<R>;
}

/** The runtime part of every service configuration (@vrata/config RuntimeConfig). */
export interface RuntimeSettings {
  readonly logLevel: LogLevel;
  readonly otlpEndpoint: string | undefined;
}

/** Returns undefined when the process is exiting because the service could not start. */
export async function runService<C extends RuntimeSettings, R extends Stoppable>(
  options: RunServiceOptions<C, R>,
): Promise<R | undefined> {
  const { proc, service } = options;
  const config = proc.loadConfig();
  if (config === undefined) {
    proc.exit(1);
    return undefined;
  }
  const logger = createLogger({
    service,
    level: config.logLevel,
    ...(proc.logDestination === undefined ? {} : { destination: proc.logDestination }),
  });
  // Node would print the raw error to stderr, bound query parameters included (SEC-DATA-03). The
  // state is unknown after that, so the process ends all the same.
  proc.onCrash((error) => {
    logger.fatal({ err: error }, `${service} crashed`);
    proc.exit(1);
  });
  const telemetry = startTelemetry({ service, otlpEndpoint: config.otlpEndpoint, logger });

  let running: R;
  try {
    running = await options.start(config, logger, telemetry);
  } catch (error: unknown) {
    // Logged through the redacting logger, never printed raw (SEC-DATA-03).
    logger.fatal({ err: error }, `${service} failed to start`);
    await telemetry.shutdown();
    proc.exit(1);
    return undefined;
  }

  installShutdown(running, telemetry, logger, proc);
  return running;
}

/**
 * SIGTERM/SIGINT: stop, flush telemetry; exit with 1 anyway after `timeoutMs`. The timer keeps
 * running after a clean stop: it does not hold the process, but ends one that a forgotten
 * connection or timer would keep alive.
 */
export function installShutdown(
  running: Stoppable,
  telemetry: Telemetry,
  logger: Logger,
  proc: Pick<ProcessPort<unknown>, 'exit' | 'setExitCode' | 'onceSignal'>,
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
          proc.setExitCode(0);
        },
        (error: unknown) => {
          logger.error({ err: error }, 'shutdown failed');
          proc.setExitCode(1);
        },
      );
  };
  proc.onceSignal('SIGTERM', onSignal);
  proc.onceSignal('SIGINT', onSignal);
}

/** Makes `stop` idempotent and logs the first signal. */
export function onceStop(
  logger: Logger,
  service: string,
  close: () => Promise<void>,
): Stoppable['stop'] {
  let stopping: Promise<void> | undefined;
  return (signal) => {
    if (stopping === undefined) {
      logger.info({ signal }, `${service} shutting down`);
      stopping = close();
    }
    return stopping;
  };
}
