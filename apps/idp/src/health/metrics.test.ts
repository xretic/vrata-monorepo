// SPDX-License-Identifier: Apache-2.0
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createRegistry, healthContributorPoint, licenseStatePoint } from '@vrata/extensions';
import type { Telemetry } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Lifecycle } from '../core/core.js';
import { createHttpApp } from '../http/http-app.js';
import { createRequestIdGenerator } from '../http/request-id.js';
import { InternalModule } from '../internal/internal.module.js';
import { captureLogger, testConfig } from '../test-support/fixtures.js';

const SENTINEL = `collector-detail-${String(Date.now())}`;

describe('/metrics when the collection fails', () => {
  const captured = captureLogger();
  const telemetry: Telemetry = {
    enabled: false,
    scrapeMetrics: () => Promise.reject(new Error(`collection failed: ${SENTINEL}`)),
    shutdown: () => Promise.resolve(),
  };
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const registry = createRegistry({
      points: [licenseStatePoint, healthContributorPoint],
      extensions: [],
    });
    const core = {
      config: testConfig(),
      logger: captured.logger,
      registry,
      lifecycle: new Lifecycle(),
      telemetry,
    };
    app = await createHttpApp(InternalModule.forRoot(core), {
      logger: captured.logger,
      trustedProxyCidrs: [],
      nextRequestId: createRequestIdGenerator(),
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('SEC-DATA-03: answers with the uniform JSON 500 body and logs the failure once', async () => {
    const response = await app.inject({ method: 'GET', url: '/metrics' });
    const requestId = response.headers['x-request-id'];

    expect(requestId).toEqual(expect.any(String));
    expect(response.statusCode).toBe(500);
    expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(response.json()).toEqual({ error: 'internal_error', request_id: requestId });
    expect(response.body).not.toContain(SENTINEL);
    expect(captured.records().filter((record) => record['msg'] === 'request failed')).toEqual([
      expect.objectContaining({ level: 'error', status: 500, request_id: requestId }),
    ]);
  });
});
