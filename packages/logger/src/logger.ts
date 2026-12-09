// SPDX-License-Identifier: Apache-2.0
// pino JSON logger. Every line carries `service` and the request context, and passes through
// redactDeep (SEC-DATA-03). Output is always JSON: pretty-printing is done outside the process
// (`pino-pretty` on the developer's terminal), so no extra dependency ships in images.

import { pino, type DestinationStream, type LevelWithSilent, type Logger } from 'pino';
import { getLogContext } from './context.js';
import { redactDeep, redactLogArguments } from './redact.js';
import { activeTraceId } from './trace-id.js';

export type { Logger };
export type LogLevel = LevelWithSilent;

export interface LoggerOptions {
  readonly service: string;
  readonly level: LogLevel;
  /** Defaults to stdout. Tests pass an in-memory stream. */
  readonly destination?: DestinationStream;
}

export function createLogger(options: LoggerOptions): Logger {
  const settings = {
    level: options.level,
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label: string) => ({ level: label }),
      // Base bindings only: pino does not pass child bindings here (see guardBindings).
      bindings: (bindings: Record<string, unknown>) => redactDeep(bindings),
      log: (object: Record<string, unknown>) => redactDeep(object),
    },
    mixin: () => {
      const logContext = getLogContext();
      const traceId = logContext.trace_id ?? activeTraceId();
      return traceId === undefined ? { ...logContext } : { ...logContext, trace_id: traceId };
    },
    // pino runs serializers after formatters.log. redactDeep has already turned errors into
    // `{ type, message, stack, … }`; pino's default err serializer would see a plain object and
    // report `type: "Object"`, so keep the redacted form as it is.
    serializers: { err: (value: unknown) => value },
    hooks: {
      // The message and printf-style arguments never reach formatters.log (SEC-DATA-03).
      logMethod(this: unknown, args: unknown[], method: (...args: unknown[]) => void) {
        Reflect.apply(method, this, redactLogArguments(args));
      },
    },
  };
  const logger =
    options.destination === undefined ? pino(settings) : pino(settings, options.destination);
  return guardBindings(logger);
}

/**
 * pino writes child-logger bindings (`logger.child({ ... })`, `setBindings`) without calling
 * `formatters.bindings`, so they would bypass redaction. Redact them on the way in, for every
 * level of child loggers (SEC-DATA-03).
 */
function guardBindings<Levels extends string>(logger: pino.Logger<Levels>): pino.Logger<Levels> {
  const child = logger.child.bind(logger);
  const setBindings = logger.setBindings.bind(logger);
  logger.child = <ChildLevels extends string = never>(
    bindings: pino.Bindings,
    childOptions?: pino.ChildLoggerOptions<ChildLevels>,
  ) => guardBindings(child<ChildLevels>(redactDeep(bindings), childOptions));
  logger.setBindings = (bindings) => {
    setBindings(redactDeep(bindings));
  };
  return logger;
}
