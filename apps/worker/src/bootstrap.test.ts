// SPDX-License-Identifier: Apache-2.0
import { ModulesContainer } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrapWorker, type WorkerServer } from './bootstrap.js';
import { captureLogger, testConfig } from './test-support/fixtures.js';

describe('bootstrapWorker({ extensions: [] })', () => {
  const captured = captureLogger();
  let server: WorkerServer;
  let url: string;

  beforeAll(async () => {
    server = await bootstrapWorker({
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

  it('/healthz, /readyz and /metrics answer on the internal listener', async () => {
    for (const path of ['/healthz', '/readyz', '/metrics']) {
      expect((await fetch(`${url}${path}`)).status, path).toBe(200);
    }
    const listening = captured.records().find((record) => record['msg'] === 'worker listening');
    expect(listening).toMatchObject({ internal_port: expect.any(Number) as unknown });
  });

  it('serves no controllers but the ops ones', () => {
    const controllers = [...server.app.get(ModulesContainer).values()].flatMap((module) =>
      [...module.controllers.values()].map((wrapper: { readonly name: string }) => wrapper.name),
    );

    expect(controllers.sort()).toEqual(['HealthController', 'MetricsController']);
  });

  it('answers the uniform 404 for anything else', async () => {
    const response = await fetch(`${url}/v1/jobs`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: 'not_found' });
  });
});
