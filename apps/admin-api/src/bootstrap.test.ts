// SPDX-License-Identifier: Apache-2.0
import type * as ServerKit from '@vrata/server-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapAdminApi, type AdminApiServer } from './bootstrap.js';
import { captureLogger, testConfig } from './test-support/fixtures.js';

// Wraps the real startService, to read the listener settings bootstrapAdminApi passes in.
const { listenerSpecs } = vi.hoisted(() => ({
  listenerSpecs: [] as { readonly trustedProxyCidrs: readonly string[] }[],
}));
vi.mock('@vrata/server-kit', async (importOriginal) => {
  const original = await importOriginal<typeof ServerKit>();
  return {
    ...original,
    startService: <Name extends string>(options: ServerKit.StartServiceOptions<Name>) =>
      original.startService({
        ...options,
        listeners: (core) => {
          const specs = options.listeners(core);
          listenerSpecs.push(...specs);
          return specs;
        },
      }),
  };
});

describe('bootstrapAdminApi({ extensions: [] })', () => {
  const captured = captureLogger();
  let server: AdminApiServer;
  let url: string;

  beforeAll(async () => {
    server = await bootstrapAdminApi({
      extensions: [],
      config: testConfig(),
      logger: captured.logger,
      handleSignals: false,
    });
    url = await server.app.getUrl();
  });

  afterAll(async () => {
    await server.close();
  });

  it('SEC-NET-02: /healthz, /readyz and /metrics answer at the root', async () => {
    for (const path of ['/healthz', '/readyz', '/metrics']) {
      expect((await fetch(`${url}${path}`)).status, path).toBe(200);
    }
  });

  it('SEC-NET-02: ops paths are not served under /v1', async () => {
    const response = await fetch(`${url}/v1/healthz`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: 'not_found' });
  });

  it('SEC-NET-04: forwarded headers are never trusted', () => {
    expect(listenerSpecs.map((spec) => spec.trustedProxyCidrs)).toEqual([[]]);
  });

  it('logs the listening port', () => {
    const listening = captured.records().find((record) => record['msg'] === 'admin-api listening');
    expect(listening).toMatchObject({ internal_port: expect.any(Number) as unknown });
  });
});
