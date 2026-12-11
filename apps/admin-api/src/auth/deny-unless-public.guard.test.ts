// SPDX-License-Identifier: Apache-2.0
import { Controller, Get, Module } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createRegistry, healthContributorPoint, licenseStatePoint } from '@vrata/extensions';
import { startTelemetry, type Telemetry } from '@vrata/logger';
import { createHttpApp, createRequestIdGenerator, Lifecycle, Public } from '@vrata/server-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminApiModule, configureAdminApiApp } from '../app.module.js';
import { captureLogger } from '../test-support/fixtures.js';

// Stand-ins for the management controllers of B1.20.
@Controller('realms')
class UnguardedController {
  @Get()
  list(): string[] {
    return ['must never be served'];
  }
}

@Controller('ping')
class PublicController {
  // Public: test route proving that @Public() is honoured.
  @Public()
  @Get()
  ping(): { readonly ok: true } {
    return { ok: true };
  }
}

describe('admin-api routes', () => {
  let app: NestFastifyApplication;
  let telemetry: Telemetry;

  beforeAll(async () => {
    const { logger } = captureLogger();
    const registry = createRegistry({
      points: [licenseStatePoint, healthContributorPoint],
      extensions: [],
    });
    telemetry = startTelemetry({ service: 'admin-api', otlpEndpoint: undefined, logger });
    const core = { logger, registry, lifecycle: new Lifecycle(), telemetry };

    @Module({
      imports: [AdminApiModule.forRoot(core)],
      controllers: [UnguardedController, PublicController],
    })
    class TestModule {}

    app = await createHttpApp(TestModule, {
      logger,
      trustedProxyCidrs: [],
      nextRequestId: createRequestIdGenerator(),
    });
    configureAdminApiApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
    await telemetry.shutdown();
  });

  it('threat model TB3: a route without @Public() answers the uniform 401 until the JWT guard (B1.19)', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/realms' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: 'unauthorized',
      request_id: expect.any(String) as unknown,
    });
  });

  it('serves @Public() routes, under /v1', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/ping' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/ping' })).statusCode).toBe(404);
  });
});
