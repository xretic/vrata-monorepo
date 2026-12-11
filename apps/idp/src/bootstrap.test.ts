// SPDX-License-Identifier: Apache-2.0
import { PROMETHEUS_CONTENT_TYPE } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

describe('bootstrapIdp defaults', () => {
  it('logs to stdout and installs SIGTERM and SIGINT handlers when no options say otherwise', async () => {
    const before = { term: process.listeners('SIGTERM'), int: process.listeners('SIGINT') };
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const server = await bootstrapIdp({ extensions: [], config: testConfig() });
    const added = {
      term: process.listeners('SIGTERM').filter((listener) => !before.term.includes(listener)),
      int: process.listeners('SIGINT').filter((listener) => !before.int.includes(listener)),
    };
    for (const listener of added.term) process.removeListener('SIGTERM', listener);
    for (const listener of added.int) process.removeListener('SIGINT', listener);
    await server.close();
    write.mockRestore();

    expect(added.term).toHaveLength(1);
    expect(added.int).toHaveLength(1);
  });
});
