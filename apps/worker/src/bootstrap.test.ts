// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import {
  ExtensionBootstrapError,
  contribute,
  defineExtension,
  healthContributorPoint,
} from '@vrata/extensions';
import { createLogger, type Logger } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapWorker, createWorkerApp, startWorker } from './bootstrap.js';

function memoryLogger(): { readonly logger: Logger; readonly lines: () => string } {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  return {
    logger: createLogger({ service: 'worker-test', level: 'info', destination }),
    lines: () => chunks.join(''),
  };
}

describe('worker', () => {
  it('serves liveness and readiness', async () => {
    const { app } = await createWorkerApp(memoryLogger().logger, { extensions: [] });
    try {
      const fastify = app.getHttpAdapter().getInstance();
      expect((await fastify.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
      expect((await fastify.inject({ method: 'GET', url: '/readyz' })).json()).toEqual({
        status: 'up',
        checks: [],
      });
    } finally {
      await app.close();
    }
  });

  it('fails fast on an extension that targets an unknown point', async () => {
    const broken = defineExtension({
      name: 'broken',
      version: '1.0.0',
      requires: { entitlements: [] },
      contributes: [
        contribute(
          { ...healthContributorPoint, id: 'unknown.point' },
          { name: 'x', check: () => Promise.resolve({ status: 'up' as const }) },
        ),
      ],
    });
    await expect(
      createWorkerApp(memoryLogger().logger, { extensions: [broken] }),
    ).rejects.toBeInstanceOf(ExtensionBootstrapError);
  });

  it('listens and stops once', async () => {
    const { logger, lines } = memoryLogger();
    const running = await startWorker({ port: 0 }, logger, { extensions: [] });
    expect(running.service.app.getHttpServer().address()).not.toBeNull();
    await running.stop('SIGTERM');
    await running.stop('SIGINT');
    expect(lines()).toContain('worker started');
    expect(lines().match(/worker shutting down/g)).toHaveLength(1);
  });

  it('SEC-DATA-04: exits with 1 when the configuration is invalid', async () => {
    const exits: number[] = [];
    const running = await bootstrapWorker(
      { extensions: [] },
      {
        loadConfig: () => undefined,
        exit: (code) => exits.push(code),
        setExitCode: vi.fn(),
        onceSignal: vi.fn(),
        onCrash: vi.fn(),
      },
    );
    expect(running).toBeUndefined();
    expect(exits).toEqual([1]);
  });
});
