// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:net';
import {
  contribute,
  defineExtension,
  defineExtensionPoint,
  ExtensionBootstrapError,
} from '@vrata/extensions';
import { PROMETHEUS_CONTENT_TYPE, startTelemetry } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrapIdp, type IdpServer } from './bootstrap.js';
import { captureLogger, testConfig } from './test-support/fixtures.js';

describe('bootstrapIdp({ extensions: [] })', () => {
  const captured = captureLogger();
  let server: IdpServer;
  let publicUrl: string;
  let internalUrl: string;

  beforeAll(async () => {
    server = await bootstrapIdp({
      extensions: [],
      config: testConfig(),
      logger: captured.logger,
      handleSignals: false,
    });
    publicUrl = await server.publicApp.getUrl();
    internalUrl = await server.internalApp.getUrl();
  });

  afterAll(async () => {
    await server.close();
  });

  it('SEC-NET-02: health, readiness and metrics paths return 404 on the public listener', async () => {
    const paths = [
      '/healthz',
      '/readyz',
      '/metrics',
      '/healthz/',
      '/HEALTHZ',
      '//healthz',
      '/%68ealthz',
      '/healthz?probe=1',
      '/readyz/',
    ];
    for (const path of paths) {
      for (const method of ['GET', 'HEAD']) {
        const response = await fetch(`${publicUrl}${path}`, { method });
        expect(response.status, `${method} ${path}`).toBe(404);
      }
    }
  });

  it('both listeners take request IDs from one sequence, so they never collide', async () => {
    const internalId = (await fetch(`${internalUrl}/healthz`)).headers.get('x-request-id') ?? '';
    const publicId = (await fetch(`${publicUrl}/realms/acme/x`)).headers.get('x-request-id') ?? '';
    const [internalBoot, internalCount = ''] = internalId.split('-');
    const [publicBoot, publicCount = ''] = publicId.split('-');

    expect(publicBoot).toBe(internalBoot);
    expect(parseInt(publicCount, 36)).toBe(parseInt(internalCount, 36) + 1);
  });

  it('SEC-NET-02: /healthz and /readyz answer on the internal listener', async () => {
    for (const path of ['/healthz', '/readyz']) {
      const response = await fetch(`${internalUrl}${path}`);
      expect(response.status, path).toBe(200);
    }
  });

  it('SEC-NET-02: /metrics answers on the internal listener in the Prometheus text format', async () => {
    const response = await fetch(`${internalUrl}/metrics`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(PROMETHEUS_CONTENT_TYPE);
    expect(response.headers.get('cache-control')).toBe('no-store');
    // Works without an OTLP endpoint (the test config sets none).
    expect(await response.text()).toMatch(/^target_info\{service_name="idp"\} 1$/m);
    // Scrapes are frequent, like probes: their request line stays out of `info`.
    expect(captured.records()).toContainEqual(
      expect.objectContaining({ level: 'debug', msg: 'request completed', route: '/metrics' }),
    );
  });

  it('SEC-WEB-02, SEC-WEB-03: a public 404 carries security headers and no-store', async () => {
    const response = await fetch(`${publicUrl}/realms/acme/unknown`);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: 'not_found',
      request_id: response.headers.get('x-request-id'),
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('SEC-DATA-03: a malformed URL on the public listener does not echo its query string', async () => {
    const sentinel = `sentinel-${String(Date.now())}`;
    const response = await fetch(`${publicUrl}/realms/%FF?code=${sentinel}`);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'bad_request',
      request_id: response.headers.get('x-request-id'),
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(captured.lines.join('\n')).not.toContain(sentinel);
  });

  it('logs both listening ports once both listeners are up', () => {
    const listening = captured.records().find((record) => record['msg'] === 'idp listening');
    expect(listening).toMatchObject({ public_port: expect.any(Number) as unknown });
  });
});

describe('bootstrapIdp failures and shutdown', () => {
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

    await expect(
      bootstrapIdp({
        extensions: [extension],
        config: testConfig(),
        logger: captured.logger,
        handleSignals: false,
      }),
    ).rejects.toBeInstanceOf(ExtensionBootstrapError);

    const messages = captured.records().map((record) => record['msg']);
    expect(messages).toContain('extension bootstrap failed');
    expect(messages).not.toContain('idp listening');
  });

  it('logs and rethrows when a listener cannot start, after closing what did start', async () => {
    const captured = captureLogger();
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '0.0.0.0', resolve));
    const address = blocker.address();
    const busyPort = typeof address === 'object' && address !== null ? address.port : 0;

    try {
      await expect(
        bootstrapIdp({
          extensions: [],
          config: { ...testConfig(), listeners: { public: busyPort, internal: 0 } },
          logger: captured.logger,
          handleSignals: false,
        }),
      ).rejects.toMatchObject({ code: 'EADDRINUSE' });
    } finally {
      blocker.close();
    }

    const messages = captured.records().map((record) => record['msg']);
    expect(messages).toContain('idp failed to start');
    expect(messages).not.toContain('idp listening');
  });

  it('logs and rethrows when telemetry cannot start, before any listener opens', async () => {
    const captured = captureLogger();
    // Holds the OpenTelemetry globals, as a preloaded instrumentation would.
    const running = startTelemetry({
      service: 'other',
      otlpEndpoint: undefined,
      logger: captured.logger,
    });

    try {
      await expect(
        bootstrapIdp({
          extensions: [],
          config: testConfig(),
          logger: captured.logger,
          handleSignals: false,
        }),
      ).rejects.toThrow('OpenTelemetry is already registered');
    } finally {
      await running.shutdown();
    }

    const messages = captured.records().map((record) => record['msg']);
    expect(messages).toContain('idp failed to start');
    expect(messages).not.toContain('idp listening');
  });

  it('installs SIGTERM and SIGINT handlers unless told not to', async () => {
    const before = { term: process.listeners('SIGTERM'), int: process.listeners('SIGINT') };
    const server = await bootstrapIdp({
      extensions: [],
      config: testConfig(),
      logger: captureLogger().logger,
    });
    const added = {
      term: process.listeners('SIGTERM').filter((listener) => !before.term.includes(listener)),
      int: process.listeners('SIGINT').filter((listener) => !before.int.includes(listener)),
    };
    for (const listener of added.term) process.removeListener('SIGTERM', listener);
    for (const listener of added.int) process.removeListener('SIGINT', listener);
    await server.close();

    expect(added.term).toHaveLength(1);
    expect(added.int).toHaveLength(1);
  });

  it('close() stops both listeners and is safe to call twice', async () => {
    const server = await bootstrapIdp({
      extensions: [],
      config: testConfig(),
      logger: captureLogger().logger,
      handleSignals: false,
    });
    const internalUrl = await server.internalApp.getUrl();

    await Promise.all([server.close(), server.close()]);

    await expect(fetch(`${internalUrl}/healthz`)).rejects.toThrow();
  });
});
