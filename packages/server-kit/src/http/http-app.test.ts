// SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Header, HttpException, Module, Post, Req } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureLogger } from '../test-support/fixtures.js';
import { createHttpApp, fastifyOptions } from './http-app.js';
import { createRequestIdGenerator } from './request-id.js';

const SENTINEL = `sentinel-${String(Date.now())}`;
// Built at runtime, never a real token (tests rules).
const jwt = [
  Buffer.from('{"alg":"ES256"}').toString('base64url'),
  Buffer.from(`{"sub":"${SENTINEL}"}`).toString('base64url'),
  Buffer.from(SENTINEL).toString('base64url'),
].join('.');

@Controller('probe')
class ProbeController {
  @Get('boom')
  boom(): never {
    throw new Error(`refresh failed for ${jwt}`);
  }

  @Get('teapot')
  teapot(): never {
    throw new HttpException(`no tea for ${SENTINEL}`, 418);
  }

  @Get('plain')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  plain(): never {
    throw new Error('failed after the handler chose a non-JSON type');
  }

  @Get('redirect')
  redirect(): never {
    // An HttpException with a non-error status is a programming error.
    throw new HttpException('moved', 302);
  }

  @Get('client')
  client(@Req() request: FastifyRequest): { ip: string; host: string; protocol: string } {
    return { ip: request.ip, host: request.host, protocol: request.protocol };
  }

  @Post('echo')
  echo(@Body() body: unknown): { received: string } {
    return { received: typeof body };
  }

  @Post('boom')
  boomAfterBody(): never {
    throw new Error('failed after the body was parsed');
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('createHttpApp', () => {
  const captured = captureLogger();
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createHttpApp(ProbeModule, {
      logger: captured.logger,
      trustedProxyCidrs: [],
      nextRequestId: createRequestIdGenerator(),
    });
    // Listening too, for the test that needs a real socket.
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
  });

  const logOutput = () => captured.lines.join('\n');

  it('SEC-DATA-03: a 500 response contains neither the error message nor the stack', async () => {
    const response = await app.inject({ method: 'GET', url: '/probe/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.headers['x-request-id']).toEqual(expect.any(String));
    expect(response.json()).toEqual({
      error: 'internal_error',
      request_id: response.headers['x-request-id'],
    });
    // The error is logged for operators, with credential-shaped values redacted.
    const logged = captured.records().find((record) => record['msg'] === 'request failed');
    expect(logged).toMatchObject({ level: 'error', status: 500 });
    expect(logOutput()).not.toContain(jwt);
  });

  it('an error after a handler set a non-JSON type still gets the JSON body, logged once', async () => {
    const response = await app.inject({ method: 'GET', url: '/probe/plain' });
    const requestId = response.headers['x-request-id'];

    expect(response.statusCode).toBe(500);
    expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(response.json()).toEqual({ error: 'internal_error', request_id: requestId });
    expect(
      captured
        .records()
        .filter(
          (record) => record['request_id'] === requestId && record['msg'] === 'request failed',
        ),
    ).toHaveLength(1);
  });

  it('every log line written while handling a request carries its request_id', async () => {
    const url = `${await app.getUrl()}/probe/boom`;
    for (const init of [
      { method: 'GET' },
      // Over a real socket the body arrives in stream callbacks; the context must survive them.
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ padding: 'x'.repeat(64 * 1024) }),
      },
    ]) {
      const response = await fetch(url, init);
      const requestId = response.headers.get('x-request-id');
      const lines = captured.records().filter((record) => record['request_id'] === requestId);

      expect(requestId, init.method).toEqual(expect.any(String));
      expect(
        lines.map((record) => record['msg']),
        init.method,
      ).toEqual(['request failed', 'request completed']);
    }
  });

  it('SEC-DATA-03: one log line per request with the route template, never the raw URL', async () => {
    const known = await app.inject({ method: 'GET', url: `/probe/teapot?code=${SENTINEL}` });
    const unknown = await app.inject({ method: 'GET', url: `/realms/${SENTINEL}/x?code=1` });
    const completed = (requestId: unknown) =>
      captured
        .records()
        .filter((record) => record['msg'] === 'request completed')
        .find((record) => record['request_id'] === requestId);

    expect(completed(known.headers['x-request-id'])).toMatchObject({
      level: 'info',
      method: 'GET',
      route: '/probe/teapot',
      status: 418,
      duration_ms: expect.any(Number) as unknown,
    });
    expect(completed(unknown.headers['x-request-id'])).toMatchObject({
      route: '(unmatched)',
      status: 404,
    });
    expect(logOutput()).not.toContain(SENTINEL);
  });

  it.each([
    ['an unknown route', 'GET', `/missing?code=${SENTINEL}`, undefined, 404, 'not_found'],
    [
      'malformed JSON',
      'POST',
      `/probe/echo?code=${SENTINEL}`,
      `{"broken": "${SENTINEL}"`,
      400,
      'bad_request',
    ],
    [
      'a body over the limit',
      'POST',
      `/probe/echo?code=${SENTINEL}`,
      JSON.stringify({ padding: 'x'.repeat(200 * 1024) }),
      413,
      'payload_too_large',
    ],
    ['an unmapped 4xx', 'GET', '/probe/teapot', undefined, 418, 'bad_request'],
    [
      'an HttpException with a non-error status',
      'GET',
      '/probe/redirect',
      undefined,
      500,
      'internal_error',
    ],
  ] as const)(
    'SEC-DATA-03: %s gets the uniform body; nothing from the request reaches body or logs',
    async (_case, method, url, payload, status, error) => {
      const response = await app.inject({
        method,
        url,
        headers: { 'content-type': 'application/json' },
        ...(payload !== undefined && { payload }),
      });

      expect(response.statusCode).toBe(status);
      expect(response.headers['x-request-id']).toEqual(expect.any(String));
      expect(response.json()).toEqual({ error, request_id: response.headers['x-request-id'] });
      expect(response.body).not.toContain(SENTINEL);
      expect(logOutput()).not.toContain(SENTINEL);
    },
  );

  it('SEC-DATA-03: a malformed URL, rejected before any hook, gets the uniform body and headers', async () => {
    const response = await app.inject({ method: 'GET', url: `/probe/%FF?code=${SENTINEL}` });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: 'bad_request',
      request_id: response.headers['x-request-id'],
    });
    expect(response.body).not.toContain(SENTINEL);
    expect(response.headers).toMatchObject({
      'x-request-id': expect.any(String) as unknown,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    });
    // Still one request line, so URL scanning shows up in the logs, without the URL.
    expect(captured.records()).toContainEqual(
      expect.objectContaining({
        msg: 'request completed',
        route: '(unmatched)',
        status: 400,
        request_id: response.headers['x-request-id'],
      }),
    );
    expect(logOutput()).not.toContain(SENTINEL);
  });

  it('SEC-WEB-02, SEC-WEB-03: responses carry security headers and Cache-Control: no-store', async () => {
    const response = await app.inject({ method: 'GET', url: '/missing' });

    expect(response.headers).toMatchObject({
      'cache-control': 'no-store',
      'content-security-policy': expect.stringContaining("frame-ancestors 'none'") as unknown,
      'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
    });
  });

  it('SEC-NET-04: forwarded headers are ignored when no proxy is trusted', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/probe/client',
      remoteAddress: '203.0.113.7',
      headers: {
        host: 'idp.internal',
        'x-forwarded-for': '198.51.100.1',
        'x-forwarded-host': 'evil.example.com',
        'x-forwarded-proto': 'https',
      },
    });

    expect(response.json()).toEqual({ ip: '203.0.113.7', host: 'idp.internal', protocol: 'http' });
  });
});

describe('createHttpApp behind a trusted proxy', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createHttpApp(ProbeModule, {
      logger: captureLogger().logger,
      trustedProxyCidrs: ['10.213.0.10/32'],
      nextRequestId: createRequestIdGenerator(),
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const forwarded = {
    'x-forwarded-for': '198.51.100.1, 203.0.113.9',
    'x-forwarded-proto': 'https',
  };

  it('SEC-NET-04: forwarded headers count only from the configured proxy', async () => {
    const fromProxy = await app.inject({
      method: 'GET',
      url: '/probe/client',
      remoteAddress: '10.213.0.10',
      headers: forwarded,
    });
    // The right-most address the proxy did not add itself.
    expect(fromProxy.json()).toMatchObject({ ip: '203.0.113.9', protocol: 'https' });

    const fromClient = await app.inject({
      method: 'GET',
      url: '/probe/client',
      remoteAddress: '203.0.113.7',
      headers: forwarded,
    });
    expect(fromClient.json()).toMatchObject({ ip: '203.0.113.7', protocol: 'http' });
  });

  it('SEC-NET-04: X-Request-Id is never taken from the request, not even from the proxy', async () => {
    const id = '3f2b8c1e-9d4a-4f6b-8a7c-1e2d3c4b5a69';
    const send = (remoteAddress: string) =>
      app.inject({
        method: 'GET',
        url: '/probe/client',
        remoteAddress,
        headers: { 'x-request-id': id },
      });

    // Caddy still forwards a client's header unchanged; trusting it waits for B0.6.
    for (const peer of ['10.213.0.10', '203.0.113.7']) {
      const response = await send(peer);
      expect(response.headers['x-request-id'], peer).toEqual(expect.any(String));
      expect(response.headers['x-request-id'], peer).not.toBe(id);
    }
  });
});

describe('fastifyOptions', () => {
  it('turns off Fastify request logging, which would log raw URLs with query strings', () => {
    const options = fastifyOptions({
      logger: captureLogger().logger,
      trustedProxyCidrs: [],
      nextRequestId: createRequestIdGenerator(),
    });
    expect(options.logger).toBe(false);
    expect(options.logController.disableRequestLogging).toBe(true);
  });

  it('answers a router 5xx as internal_error and logs it', () => {
    const captured = captureLogger();
    const options = fastifyOptions({
      logger: captured.logger,
      trustedProxyCidrs: [],
      nextRequestId: createRequestIdGenerator(),
    });
    const sent: { status?: number; body?: unknown } = {};
    const reply = {
      elapsedTime: 0,
      code(status: number) {
        sent.status = status;
        return reply;
      },
      headers() {
        return reply;
      },
      send(body: unknown) {
        sent.body = body;
        return reply;
      },
    };
    const error = Object.assign(new Error('constraint failed'), {
      code: 'FST_ERR_ASYNC_CONSTRAINT',
      statusCode: 500,
    });

    options.frameworkErrors(
      error,
      { id: 'req-1', method: 'GET' } as unknown as FastifyRequest,
      reply as unknown as FastifyReply,
    );

    expect(sent).toEqual({ status: 500, body: { error: 'internal_error', request_id: 'req-1' } });
    expect(captured.records()).toContainEqual(
      expect.objectContaining({ level: 'error', msg: 'request failed', status: 500 }),
    );
  });
});
