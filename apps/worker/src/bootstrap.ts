// SPDX-License-Identifier: Apache-2.0
// Composition root of the worker (ADR-0014). The open-source entry point (main.ts) and
// enterprise entry points (ee/apps/worker, Phase 4) call bootstrapWorker with a fixed list of
// extensions; nothing is ever loaded from a path, a URL or an environment variable.
//
// Queue consumers arrive with B1.17; their shutdown step ("stop taking jobs, wait for the
// running ones") then goes before the listener closes, so /readyz is 503 while jobs finish.

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadConfigOrExit, workerConfig, type WorkerConfig } from '@vrata/config';
import type { VrataExtension } from '@vrata/extensions';
import { createLogger, type Logger } from '@vrata/logger';
import { startService } from '@vrata/server-kit';
import { WorkerModule } from './worker.module.js';

export interface BootstrapOptions {
  /** Fixed at build time: `[]` for the open-source build. */
  readonly extensions: readonly VrataExtension[];
  /** Defaults to the validated environment (`loadConfigOrExit(workerConfig)`). */
  readonly config?: WorkerConfig;
  /** Defaults to a JSON logger on stdout. */
  readonly logger?: Logger;
  /** Install SIGTERM/SIGINT handlers that call close(). Default true; tests pass false. */
  readonly handleSignals?: boolean;
}

export interface WorkerServer {
  readonly app: NestFastifyApplication;
  /** Graceful shutdown: draining, listener, telemetry. Idempotent. */
  close(): Promise<void>;
}

export async function bootstrapWorker(options: BootstrapOptions): Promise<WorkerServer> {
  const config = options.config ?? loadConfigOrExit(workerConfig);
  const logger = options.logger ?? createLogger({ service: 'worker', level: config.logLevel });

  const running = await startService({
    service: 'worker',
    extensions: options.extensions,
    logger,
    otlpEndpoint: config.otlpEndpoint,
    handleSignals: options.handleSignals !== false,
    listeners: (core) => [
      {
        name: 'internal',
        module: WorkerModule.forRoot(core),
        port: config.port,
        // Only Docker's probe and Prometheus call the worker; no proxy ever forwards to it
        // (SEC-NET-04).
        trustedProxyCidrs: [],
      },
    ],
  });
  return { app: running.apps.internal, close: () => running.close() };
}
