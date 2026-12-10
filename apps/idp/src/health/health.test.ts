// SPDX-License-Identifier: Apache-2.0
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createRegistry, healthContributorPoint, licenseStatePoint } from '@vrata/extensions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Lifecycle } from '../core/core.js';
import { createHttpApp } from '../http/http-app.js';
import { InternalModule } from '../internal/internal.module.js';
import { captureLogger, testConfig } from '../test-support/fixtures.js';

describe('health endpoints (internal listener)', () => {
  const { logger } = captureLogger();
  const lifecycle = new Lifecycle();
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const registry = createRegistry({
      points: [licenseStatePoint, healthContributorPoint],
      extensions: [],
    });
    const core = { config: testConfig(), logger, registry, lifecycle };
    app = await createHttpApp(InternalModule.forRoot(core), { logger, trustedProxyCidrs: [] });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('/healthz and /readyz report up while the process runs', async () => {
    for (const url of ['/healthz', '/readyz']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode, url).toBe(200);
      expect(response.json(), url).toEqual({ status: 'up' });
    }
  });

  it('/readyz returns 503 once shutdown has started; /healthz still answers', async () => {
    lifecycle.startDraining();

    const ready = await app.inject({ method: 'GET', url: '/readyz' });
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toEqual({ status: 'down' });

    const live = await app.inject({ method: 'GET', url: '/healthz' });
    expect(live.statusCode).toBe(200);
  });
});
