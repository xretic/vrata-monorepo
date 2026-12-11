// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:net';
import { Module } from '@nestjs/common';
import {
  contribute,
  defineExtension,
  defineExtensionPoint,
  ExtensionBootstrapError,
} from '@vrata/extensions';
import { startTelemetry } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import type { ServiceCore } from './core.js';
import { OpsModule } from './health/ops.module.js';
import { startService, type StartServiceOptions } from './service.js';
import { captureLogger } from './test-support/fixtures.js';

@Module({})
class EmptyModule {}

type Names = 'internal' | 'public';

function options(overrides: Partial<StartServiceOptions<Names>> = {}): StartServiceOptions<Names> {
  return {
    service: 'test-service',
    extensions: [],
    logger: captureLogger().logger,
    otlpEndpoint: undefined,
    handleSignals: false,
    listeners: (core: ServiceCore) => [
      { name: 'internal', module: OpsModule.forRoot(core), port: 0, trustedProxyCidrs: [] },
      { name: 'public', module: EmptyModule, port: 0, trustedProxyCidrs: [] },
    ],
    ...overrides,
  };
}

const messagesOf = (captured: ReturnType<typeof captureLogger>) =>
  captured.records().map((record) => record['msg']);

describe('startService', () => {
  it('starts every listener, logs their ports, and close() stops them all', async () => {
    const captured = captureLogger();
    const running = await startService(options({ logger: captured.logger }));
    const internalUrl = await running.apps.internal.getUrl();

    expect(
      captured.records().find((record) => record['msg'] === 'test-service listening'),
    ).toMatchObject({
      internal_port: expect.any(Number) as unknown,
      public_port: expect.any(Number) as unknown,
      license: 'community',
    });
    expect((await fetch(`${internalUrl}/healthz`)).status).toBe(200);

    await Promise.all([running.close(), running.close()]);

    await expect(fetch(`${internalUrl}/healthz`)).rejects.toThrow();
    expect(messagesOf(captured)).toContain('test-service stopped');
  });

  it('fails before listening when an extension targets an unknown point', async () => {
    const captured = captureLogger();
    const unknownPoint = defineExtensionPoint<{ run(): void }, 'many'>({
      id: 'test.unknown',
      version: 1,
      cardinality: 'many',
      failure: 'open',
      defaults: [],
    });
    const extension = defineExtension({
      name: 'test-extension',
      version: '1.0.0',
      requires: { entitlements: [] },
      contributes: [contribute(unknownPoint, { run: () => undefined })],
    });
    const listeners = vi.fn(options().listeners);

    await expect(
      startService(options({ extensions: [extension], logger: captured.logger, listeners })),
    ).rejects.toBeInstanceOf(ExtensionBootstrapError);

    expect(messagesOf(captured)).toContain('extension bootstrap failed');
    expect(listeners).not.toHaveBeenCalled();
  });

  it('logs and rethrows when a listener cannot start, after closing what did start', async () => {
    const captured = captureLogger();
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '0.0.0.0', resolve));
    const address = blocker.address();
    const busyPort = typeof address === 'object' && address !== null ? address.port : 0;

    try {
      await expect(
        startService(
          options({
            logger: captured.logger,
            listeners: (core) => [
              { name: 'internal', module: OpsModule.forRoot(core), port: 0, trustedProxyCidrs: [] },
              { name: 'public', module: EmptyModule, port: busyPort, trustedProxyCidrs: [] },
            ],
          }),
        ),
      ).rejects.toMatchObject({ code: 'EADDRINUSE' });
    } finally {
      blocker.close();
    }

    expect(messagesOf(captured)).toContain('test-service failed to start');
    expect(messagesOf(captured)).not.toContain('test-service listening');
  });

  it('logs and rethrows when telemetry cannot start, before any listener opens', async () => {
    const captured = captureLogger();
    // Holds the OpenTelemetry globals, as a preloaded instrumentation would.
    const other = startTelemetry({
      service: 'other',
      otlpEndpoint: undefined,
      logger: captured.logger,
    });
    const listeners = vi.fn(options().listeners);

    try {
      await expect(startService(options({ logger: captured.logger, listeners }))).rejects.toThrow(
        'OpenTelemetry is already registered',
      );
    } finally {
      await other.shutdown();
    }

    expect(messagesOf(captured)).toContain('test-service failed to start');
    expect(listeners).not.toHaveBeenCalled();
  });

  it('close() still closes the other listeners and flushes telemetry when one close fails', async () => {
    const running = await startService(options());
    const publicApp = running.apps.public;
    const internalUrl = await running.apps.internal.getUrl();
    const realClose = publicApp.close.bind(publicApp);
    vi.spyOn(publicApp, 'close').mockImplementationOnce(async () => {
      await realClose();
      throw new Error('close failed');
    });

    await expect(running.close()).rejects.toThrow('close failed');

    await expect(fetch(`${internalUrl}/healthz`)).rejects.toThrow();
    // Telemetry was shut down: the OpenTelemetry globals are free for the next start.
    const next = await startService(options());
    await next.close();
  });

  it('installs SIGTERM and SIGINT handlers only when asked to', async () => {
    const before = { term: process.listeners('SIGTERM'), int: process.listeners('SIGINT') };
    const running = await startService(options({ handleSignals: true }));
    const added = {
      term: process.listeners('SIGTERM').filter((listener) => !before.term.includes(listener)),
      int: process.listeners('SIGINT').filter((listener) => !before.int.includes(listener)),
    };
    for (const listener of added.term) process.removeListener('SIGTERM', listener);
    for (const listener of added.int) process.removeListener('SIGINT', listener);
    await running.close();

    expect(added.term).toHaveLength(1);
    expect(added.int).toHaveLength(1);
  });
});
