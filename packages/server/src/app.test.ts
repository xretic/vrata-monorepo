// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { Body, Controller, Get, Module, Post, Req } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { HealthContributor } from '@vrata/extensions';
import { createLogger, type Logger } from '@vrata/logger';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServiceApp } from './app.js';
import { HealthModule } from './health.js';
import { nameRoute } from './security.js';

function memoryLogger(): { readonly logger: Logger; readonly lines: () => string } {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  return {
    logger: createLogger({ service: 'server-test', level: 'info', destination }),
    lines: () => chunks.join(''),
  };
}

@Controller()
class FailingController {
  @Get('boom')
  boom(): never {
    throw new Error('internal-detail-marker at /srv/app/src/internal.ts:42');
  }
}

@Module({ controllers: [FailingController] })
class FailingModule {}

const contributor = (name: string, status: 'up' | 'down'): HealthContributor => ({
  name,
  check: () => Promise.resolve({ status, detail: 'postgres://user@db:5432' }),
});

let app: NestFastifyApplication | undefined;

async function create(
  module: Parameters<typeof createServiceApp>[0],
  logger: Logger = memoryLogger().logger,
): Promise<NestFastifyApplication> {
  app = await createServiceApp(module, { trustedProxyCidrs: [] }, logger);
  return app;
}

function inject(target: NestFastifyApplication, url: string, method: 'GET' | 'POST' = 'GET') {
  return target.getHttpAdapter().getInstance().inject({ method, url });
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

@Controller()
class RequestIdController {
  @Get('id')
  id(@Req() request: { readonly id: string }): { id: string } {
    return { id: request.id };
  }
}

@Module({ controllers: [RequestIdController] })
class RequestIdModule {}

describe('request ids', () => {
  it('SEC-DATA-05: are unguessable and unique across processes, for the audit trail', async () => {
    const target = await create(RequestIdModule);
    const ids = await Promise.all(
      [1, 2].map(async () => (await inject(target, '/id')).json<{ id: string }>().id),
    );
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^[\w-]{22}$/);
  });
});

describe('HealthModule', () => {
  it('answers liveness', async () => {
    const response = await inject(await create(HealthModule.forRoot([])), '/healthz');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'up' });
  });

  it('readiness is up with no contributors', async () => {
    const response = await inject(await create(HealthModule.forRoot([])), '/readyz');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'up', checks: [] });
  });

  it('SEC-DATA-03: readiness is 503 when a contributor is down and never shows its detail', async () => {
    const target = await create(
      HealthModule.forRoot([contributor('db', 'down'), contributor('cache', 'up')]),
    );
    const response = await inject(target, '/readyz');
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

  it('has no metrics without telemetry', async () => {
    const response = await inject(await create(HealthModule.forRoot([])), '/metrics');
    expect(response.statusCode).toBe(404);
  });
});

describe('HTTP hardening', () => {
  it('limits how long a client may take to send a request', async () => {
    const server = (await create(HealthModule.forRoot([]))).getHttpServer() as {
      requestTimeout: number;
      headersTimeout: number;
    };
    expect(server.requestTimeout).toBe(30_000);
    expect(server.headersTimeout).toBe(30_000);
  });

  it('logs a hijacked request under the name its handler gives it', async () => {
    const { logger, lines } = memoryLogger();
    app = await createServiceApp(
      HealthModule.forRoot([]),
      {
        trustedProxyCidrs: [],
        configure: (fastify) => {
          fastify.addHook('onRequest', (request, reply, done) => {
            if (!request.url.startsWith('/mounted/')) {
              done();
              return;
            }
            nameRoute(request, '/mounted/:thing');
            void reply.hijack();
            reply.raw.end('ok');
          });
        },
      },
      logger,
    );
    await inject(app, '/mounted/secret-thing?code=x');
    await vi.waitFor(() => {
      expect(lines()).toContain('"route":"/mounted/:thing"');
    });
    expect(lines()).not.toContain('secret-thing');
  });

  it('SEC-WEB-02/03: sends security headers and no-store', async () => {
    const response = await inject(await create(HealthModule.forRoot([])), '/healthz');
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
  });

  it('SEC-WEB-03: error responses are no-store too', async () => {
    const response = await inject(await create(HealthModule.forRoot([])), '/nope');
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

@Controller('things')
class ThingsController {
  @Get()
  list(): readonly string[] {
    return [];
  }
}

@Module({ imports: [HealthModule.forRoot([])], controllers: [ThingsController] })
class VersionedModule {}

describe('route prefix', () => {
  it('puts API routes under the prefix and keeps health paths unprefixed', async () => {
    app = await createServiceApp(
      VersionedModule,
      { trustedProxyCidrs: [], routePrefix: 'v1' },
      memoryLogger().logger,
    );
    expect((await inject(app, '/v1/things')).statusCode).toBe(200);
    expect((await inject(app, '/things')).statusCode).toBe(404);
    expect((await inject(app, '/healthz')).statusCode).toBe(200);
    expect((await inject(app, '/v1/healthz')).statusCode).toBe(404);
  });
});

describe('configure', () => {
  it('runs hooks after the hardening hooks and before body parsing', async () => {
    app = await createServiceApp(
      VersionedModule,
      {
        trustedProxyCidrs: [],
        configure: (fastify) => {
          fastify.addHook('onRequest', async (request, reply) => {
            if (request.url !== '/raw') return;
            void reply.hijack();
            reply.raw.writeHead(200, { 'content-type': 'text/plain' });
            reply.raw.end(String(reply.raw.getHeader('x-frame-options')));
            await Promise.resolve();
          });
        },
      },
      memoryLogger().logger,
    );
    // A form post that Fastify itself would refuse (415) reaches the hook untouched, and the
    // helmet headers set before it are already on the raw response.
    const response = await app.inject({
      method: 'POST',
      url: '/raw',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'a=1',
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('DENY');
  });
});

@Controller()
class EchoController {
  @Post('echo')
  echo(@Body() body: unknown): { readonly body: unknown } {
    return { body };
  }
}

@Module({ controllers: [EchoController] })
class EchoModule {}

@Controller()
class AddressController {
  @Get('address')
  address(@Req() request: { readonly ip: string }): { readonly ip: string } {
    return { ip: request.ip };
  }
}

@Module({ controllers: [AddressController] })
class AddressModule {}

describe('SEC-NET-04: the client address', () => {
  // The audit log and, later, rate limits rely on it.
  it.each([
    ['no proxy is trusted', [], '10.213.0.10', '203.0.113.9', '10.213.0.10'],
    [
      'the peer is no trusted proxy',
      ['10.213.0.10/32'],
      '10.213.0.11',
      '203.0.113.9',
      '10.213.0.11',
    ],
    ['the peer is the proxy', ['10.213.0.10/32'], '10.213.0.10', '203.0.113.9', '203.0.113.9'],
    // Caddy appends the address it saw to whatever the client had sent.
    [
      'the client forged an entry',
      ['10.213.0.10/32'],
      '10.213.0.10',
      '192.0.2.1, 203.0.113.9',
      '203.0.113.9',
    ],
  ])('when %s', async (_name, trustedProxyCidrs, remoteAddress, forwarded, expected) => {
    app = await createServiceApp(AddressModule, { trustedProxyCidrs }, memoryLogger().logger);
    const response = await app.inject({
      method: 'GET',
      url: '/address',
      remoteAddress,
      headers: { 'x-forwarded-for': forwarded },
    });
    expect(response.json()).toEqual({ ip: expected });
  });
});

describe('/metrics', () => {
  it('serves what the telemetry collects as Prometheus text', async () => {
    const source = { scrapeMetrics: () => Promise.resolve('up 1\n') };
    const response = await inject(await create(HealthModule.forRoot([], source)), '/metrics');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(response.body).toBe('up 1\n');
  });

  it('SEC-DATA-03: a failed collection is a bare 500', async () => {
    const source = { scrapeMetrics: () => Promise.reject(new Error('collector-detail')) };
    const response = await inject(await create(HealthModule.forRoot([], source)), '/metrics');
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'server_error' });
  });
});

describe('malformed requests', () => {
  const JSON_TYPE = 'application/json';

  it.each([
    ['broken JSON', JSON_TYPE, '{"a":', 400, 'invalid_request'],
    ['an empty body', JSON_TYPE, '', 400, 'invalid_request'],
    ['a __proto__ key', JSON_TYPE, '{"__proto__":{"admin":true}}', 400, 'invalid_request'],
    ['a body over the limit', JSON_TYPE, `"${'x'.repeat(65_536)}"`, 413, 'request_too_large'],
    ['another media type', 'application/xml', '<a/>', 415, 'unsupported_media_type'],
  ])('%s is a bare client error, not a 500', async (_name, type, payload, status, error) => {
    const { logger, lines } = memoryLogger();
    const response = await (
      await create(EchoModule, logger)
    ).inject({ method: 'POST', url: '/echo', headers: { 'content-type': type }, payload });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error });
    expect(lines()).not.toContain('request failed');
  });

  it('a URL that cannot be decoded is not repeated in the answer', async () => {
    const response = await inject(await create(EchoModule), '/echo/%E0%A4%A?marker');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid_request' });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

describe('error responses', () => {
  it('SEC-DATA-03: unexpected errors return a bare code, no message or stack', async () => {
    const { logger, lines } = memoryLogger();
    const response = await inject(await create(FailingModule, logger), '/boom');
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'server_error' });
    expect(response.body).not.toContain('internal-detail-marker');
    expect(response.body).not.toContain('internal.ts');
    expect(lines()).toContain('request failed');
    expect(lines()).toContain('"route":"/boom"');
  });

  it('SEC-DATA-03: unmatched paths are not logged verbatim', async () => {
    const { logger, lines } = memoryLogger();
    await inject(await create(HealthModule.forRoot([]), logger), '/realms/x/token?code=abc123');
    expect(lines()).toContain('"route":"(unmatched)"');
    expect(lines()).not.toContain('abc123');
  });

  it('wrong method on a known path returns a bare code', async () => {
    const response = await inject(await create(HealthModule.forRoot([])), '/healthz', 'POST');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });
});
