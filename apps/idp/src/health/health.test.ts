// SPDX-License-Identifier: Apache-2.0
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  contribute,
  createRegistry,
  defineExtension,
  healthContributorPoint,
  licenseStatePoint,
  type HealthResult,
} from '@vrata/extensions';
import { startTelemetry } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Lifecycle } from '../core/core.js';
import { createHttpApp } from '../http/http-app.js';
import { createRequestIdGenerator } from '../http/request-id.js';
import { InternalModule } from '../internal/internal.module.js';
import { captureLogger, testConfig } from '../test-support/fixtures.js';

describe('health endpoints (internal listener)', () => {
  const { logger } = captureLogger();
  const lifecycle = new Lifecycle();
  const telemetry = startTelemetry({ service: 'idp', otlpEndpoint: undefined, logger });
  let storage: HealthResult['status'] = 'up';
  let drainDuringCheck = false;
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const registry = createRegistry({
      points: [licenseStatePoint, healthContributorPoint],
      extensions: [
        defineExtension({
          name: 'test-storage',
          version: '1.0.0',
          requires: { entitlements: [] },
          contributes: [
            contribute(healthContributorPoint, {
              name: 'storage',
              check: () => {
                if (drainDuringCheck) lifecycle.startDraining();
                return Promise.resolve({ status: storage });
              },
            }),
          ],
        }),
      ],
    });
    const core = { config: testConfig(), logger, registry, lifecycle, telemetry };
    app = await createHttpApp(InternalModule.forRoot(core), {
      logger,
      trustedProxyCidrs: [],
      nextRequestId: createRequestIdGenerator(),
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await telemetry.shutdown();
  });

  const readyz = () => app.inject({ method: 'GET', url: '/readyz' });

  it('/healthz is up; /readyz reports the health contributors of the registry', async () => {
    const live = await app.inject({ method: 'GET', url: '/healthz' });
    expect(live.statusCode).toBe(200);
    expect(live.json()).toEqual({ status: 'up' });

    const ready = await readyz();
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toEqual({ status: 'up', checks: { storage: 'up' } });
  });

  it('/readyz stays 200 when degraded and turns 503 when a contributor is down', async () => {
    storage = 'degraded';
    const degraded = await readyz();
    expect(degraded.statusCode).toBe(200);
    expect(degraded.json()).toMatchObject({ status: 'degraded' });

    storage = 'down';
    const down = await readyz();
    expect(down.statusCode).toBe(503);
    expect(down.json()).toEqual({ status: 'down', checks: { storage: 'down' } });
    storage = 'up';
  });

  it('/readyz returns 503 when shutdown starts while the checks run', async () => {
    drainDuringCheck = true;
    const ready = await readyz();
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toMatchObject({ status: 'down' });
  });

  it('/readyz returns 503 once shutdown has started; /healthz still answers', async () => {
    lifecycle.startDraining();

    const ready = await readyz();
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toMatchObject({ status: 'down' });

    const live = await app.inject({ method: 'GET', url: '/healthz' });
    expect(live.statusCode).toBe(200);
  });
});
