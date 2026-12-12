// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { Controller, Get, Module } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  ExtensionBootstrapError,
  contribute,
  defineExtension,
  healthContributorPoint,
  licenseStatePoint,
  type VrataExtension,
} from '@vrata/extensions';
import { createLogger, type Logger } from '@vrata/logger';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, createIdpApps, startIdp, type IdpApps } from './bootstrap.js';

const HEALTH_PATHS = ['/healthz', '/readyz', '/metrics'] as const;

function memoryLogger(): { readonly logger: Logger; readonly lines: () => string } {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  return {
    logger: createLogger({ service: 'idp-test', level: 'info', destination }),
    lines: () => chunks.join(''),
  };
}

function healthExtension(name: string, status: 'up' | 'down'): VrataExtension {
  return defineExtension({
    name,
    version: '1.0.0',
    requires: { entitlements: [] },
    contributes: [
      contribute(healthContributorPoint, {
        name,
        check: () => Promise.resolve({ status, detail: 'postgres://user:pw@db:5432' }),
      }),
    ],
  });
}

let apps: IdpApps | undefined;

async function start(extensions: readonly VrataExtension[] = []): Promise<IdpApps> {
  apps = await createIdpApps({ trustedProxyCidrs: [] }, memoryLogger().logger, { extensions });
  return apps;
}

function inject(app: NestFastifyApplication, url: string, method: 'GET' | 'POST' = 'GET') {
  return app.getHttpAdapter().getInstance().inject({ method, url });
}

afterEach(async () => {
  await apps?.close();
  apps = undefined;
});

describe('idp listeners', () => {
  it.each(HEALTH_PATHS)('SEC-NET-02: public listener returns 404 for %s', async (path) => {
    const { publicApp } = await start();
    const response = await inject(publicApp, path);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });

  it('internal listener answers liveness', async () => {
    const { internalApp } = await start();
    const response = await inject(internalApp, '/healthz');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'up' });
  });

  it('readiness is up with no contributors', async () => {
    const { internalApp } = await start();
    const response = await inject(internalApp, '/readyz');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'up', checks: [] });
  });

  it('SEC-DATA-03: readiness is 503 when a contributor is down and never shows its detail', async () => {
    const { internalApp } = await start([
      healthExtension('db', 'down'),
      healthExtension('cache', 'up'),
    ]);
    const response = await inject(internalApp, '/readyz');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'down',
      checks: [
        { name: 'db', status: 'down' },
        { name: 'cache', status: 'up' },
      ],
    });
    expect(response.body).not.toContain('postgres://');
  });

  it('metrics path is internal and not implemented yet', async () => {
    const { internalApp } = await start();
    const response = await inject(internalApp, '/metrics');
    expect(response.statusCode).toBe(501);
  });

  it('fails fast on an extension that targets an unknown point', async () => {
    const unknownPoint = { ...healthContributorPoint, id: 'unknown.point' };
    const broken = defineExtension({
      name: 'broken',
      version: '1.0.0',
      requires: { entitlements: [] },
      contributes: [
        contribute(unknownPoint, {
          name: 'x',
          check: () => Promise.resolve({ status: 'up' as const }),
        }),
      ],
    });
    await expect(start([broken])).rejects.toBeInstanceOf(ExtensionBootstrapError);
  });

  it('uses the community license without extensions', async () => {
    const { registry } = await start();
    expect(registry.license.state).toBe('community');
    expect(registry.resolve(licenseStatePoint).current().state).toBe('community');
  });
});

describe('HTTP hardening', () => {
  it.each(['public', 'internal'] as const)(
    'SEC-WEB-02/03: %s listener sends security headers and no-store',
    async (listener) => {
      const started = await start();
      const app = listener === 'public' ? started.publicApp : started.internalApp;
      const response = await inject(app, '/healthz');
      const headers = response.headers;
      expect(headers['cache-control']).toBe('no-store');
      expect(headers['strict-transport-security']).toBe(
        'max-age=63072000; includeSubDomains; preload',
      );
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['cross-origin-opener-policy']).toBe('same-origin');
      expect(headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(headers['x-frame-options']).toBe('DENY');
      expect(headers['content-security-policy']).toContain("default-src 'none'");
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(headers['x-powered-by']).toBeUndefined();
    },
  );
});

@Controller()
class FailingController {
  @Get('boom')
  boom(): never {
    throw new Error('internal-detail-marker at /srv/app/src/internal.ts:42');
  }
}

@Module({ controllers: [FailingController] })
class FailingModule {}

describe('error responses', () => {
  it('SEC-DATA-03: unexpected errors return a bare code, no message or stack', async () => {
    const { logger, lines } = memoryLogger();
    const app = await createApp(FailingModule, { trustedProxyCidrs: [] }, logger);
    try {
      const response = await inject(app, '/boom');
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({ error: 'server_error' });
      expect(response.body).not.toContain('internal-detail-marker');
      expect(response.body).not.toContain('internal.ts');
      expect(lines()).toContain('request failed');
      expect(lines()).toContain('"route":"/boom"');
    } finally {
      await app.close();
    }
  });

  it('SEC-DATA-03: unmatched paths are not logged verbatim', async () => {
    const { logger, lines } = memoryLogger();
    apps = await createIdpApps({ trustedProxyCidrs: [] }, logger, { extensions: [] });
    await inject(apps.publicApp, '/realms/x/token?code=abc123secret');
    expect(lines()).toContain('"route":"(unmatched)"');
    expect(lines()).not.toContain('abc123secret');
  });

  it('wrong method on a known path still returns a bare code', async () => {
    const { internalApp } = await start();
    const response = await inject(internalApp, '/healthz', 'POST');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });
});

describe('startIdp', () => {
  it('listens on both ports and stops gracefully', async () => {
    const { logger, lines } = memoryLogger();
    const running = await startIdp(
      { trustedProxyCidrs: [], listeners: { public: 0, internal: 0 } },
      logger,
      { extensions: [] },
    );
    try {
      const publicUrl = running.apps.publicApp.getHttpServer().address();
      const internalUrl = running.apps.internalApp.getHttpServer().address();
      expect(publicUrl).not.toBeNull();
      expect(internalUrl).not.toBeNull();
      expect(lines()).toContain('idp started');
    } finally {
      await running.stop('SIGTERM');
    }
    expect(lines()).toContain('idp shutting down');
    // A second signal during shutdown is ignored.
    await running.stop('SIGINT');
    expect(lines().match(/idp shutting down/g)).toHaveLength(1);
  });
});
