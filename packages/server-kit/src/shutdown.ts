// SPDX-License-Identifier: Apache-2.0
// SIGTERM/SIGINT handling. The process runs as PID 1 in the distroless image, so nobody else
// turns the signal into a shutdown.

import type { Logger } from '@vrata/logger';

export interface Closable {
  close(): Promise<void>;
}

export interface SignalHandlerOptions {
  /** Service name for the log messages (`idp`, `admin-api`, `worker`). */
  readonly service: string;
  /** Limit for the whole shutdown, and for leaked handles that keep the process alive after it. */
  readonly timeoutMs: number;
  readonly exit: (code: number) => void;
}

export function createSignalHandler(
  server: Closable,
  logger: Logger,
  options: SignalHandlerOptions,
): (signal: NodeJS.Signals) => void {
  return (signal) => {
    logger.info({ signal }, `${options.service} shutting down`);
    // Stays armed after a clean close: if a leaked handle keeps the process alive, it still
    // exits on our terms before Docker's SIGKILL. unref() lets a clean process exit at once.
    const timer = setTimeout(() => {
      logger.error({ timeout_ms: options.timeoutMs }, `${options.service} shutdown timed out`);
      options.exit(1);
    }, options.timeoutMs);
    timer.unref();
    server.close().catch((error: unknown) => {
      logger.error({ err: error }, `${options.service} shutdown failed`);
      options.exit(1);
    });
  };
}
