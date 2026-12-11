// SPDX-License-Identifier: Apache-2.0
// Sends NestJS's own messages (startup, route mapping, framework errors) to the service logger,
// so every line is JSON and goes through redaction (SEC-DATA-03).

import type { LoggerService } from '@nestjs/common';
import type { Logger } from '@vrata/logger';

type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

export class NestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: unknown, ...params: unknown[]): void {
    this.write('info', message, params);
  }

  error(message: unknown, ...params: unknown[]): void {
    this.write('error', message, params);
  }

  warn(message: unknown, ...params: unknown[]): void {
    this.write('warn', message, params);
  }

  debug(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }

  verbose(message: unknown, ...params: unknown[]): void {
    this.write('trace', message, params);
  }

  fatal(message: unknown, ...params: unknown[]): void {
    this.write('fatal', message, params);
  }

  /** Nest passes the context (class name) as the last string parameter. */
  private write(level: Level, message: unknown, params: readonly unknown[]): void {
    const last = params.at(-1);
    const context = typeof last === 'string' ? last : undefined;
    const details = context === undefined ? params : params.slice(0, -1);
    const isText = typeof message === 'string';
    const isError = message instanceof Error;
    const fields = {
      nest_context: context,
      ...(details.length > 0 && { details }),
      ...(isError && { err: message }),
      // Anything else (an object) goes into a field, where redaction sees it.
      ...(!isText && !isError && { nest_message: message }),
    };
    this.logger[level](fields, isText ? message : isError ? message.message : 'nest message');
  }
}
