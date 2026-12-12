// SPDX-License-Identifier: Apache-2.0
// Routes NestJS framework logs into the pino logger, so every line is JSON and redacted
// (SEC-DATA-03). Nest's own console logger would print plain text outside redaction.

import type { LoggerService } from '@nestjs/common';
import type { Logger } from '@vrata/logger';

export class NestPinoLogger implements LoggerService {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  log(message: unknown, context?: unknown): void {
    // Route and module registration lines are noise at info level.
    this.#logger.debug(fields(context), text(message));
  }

  /** Nest calls `error(message, stack?, context?)`; the logger redacts the stack. */
  error(message: unknown, stack?: unknown, context?: unknown): void {
    const withStack = typeof stack === 'string' ? { stack } : {};
    this.#logger.error({ ...fields(context), ...withStack }, text(message));
  }

  warn(message: unknown, context?: unknown): void {
    this.#logger.warn(fields(context), text(message));
  }

  debug(message: unknown, context?: unknown): void {
    this.#logger.debug(fields(context), text(message));
  }

  verbose(message: unknown, context?: unknown): void {
    this.#logger.trace(fields(context), text(message));
  }

  fatal(message: unknown, context?: unknown): void {
    this.#logger.fatal(fields(context), text(message));
  }
}

function fields(context: unknown): { readonly nest_context?: string } {
  return typeof context === 'string' ? { nest_context: context } : {};
}

function text(message: unknown): string {
  if (typeof message === 'string') return message;
  if (message instanceof Error) return message.message;
  return 'nest log';
}
