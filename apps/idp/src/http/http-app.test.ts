// SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, HttpException, Module, Post, Req } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureLogger } from '../test-support/fixtures.js';
import { createHttpApp, fastifyOptions } from './http-app.js';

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
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('createHttpApp', () => {
  const captured = captureLogger();
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createHttpApp(ProbeModule, { logger: captured.logger, trustedProxyCidrs: [] });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const logOutput = () => captured.lines.join('\n');

  it('SEC-DATA-03: a 500 response contains neither the error message nor the stack', async () => {
    const response = await app.inject({ method: 'GET', url: '/probe/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'internal_error' });
    // The error is logged for operators, with credential-shaped values redacted.
    const logged = captured.records().find((record) => record['msg'] === 'request failed');
    expect(logged).toMatchObject({ level: 'error', status: 500 });
    expect(logOutput()).not.toContain(jwt);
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
      expect(response.json()).toEqual({ error });
      expect(response.body).not.toContain(SENTINEL);
      expect(logOutput()).not.toContain(SENTINEL);
    },
  );

  it('SEC-DATA-03: a malformed URL, rejected before any hook, gets the uniform body and headers', async () => {
    const response = await app.inject({ method: 'GET', url: `/probe/%FF?code=${SENTINEL}` });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'bad_request' });
    expect(response.body).not.toContain(SENTINEL);
    expect(response.headers).toMatchObject({
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    });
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
});

describe('fastifyOptions', () => {
  it('turns off Fastify request logging, which would log raw URLs with query strings', () => {
    const options = fastifyOptions({ logger: captureLogger().logger, trustedProxyCidrs: [] });
    expect(options.logger).toBe(false);
    expect(options.logController.disableRequestLogging).toBe(true);
  });

  it('answers a router 5xx as internal_error and logs it', () => {
    const captured = captureLogger();
    const options = fastifyOptions({ logger: captured.logger, trustedProxyCidrs: [] });
    const sent: { status?: number; body?: unknown } = {};
    const reply = {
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
      {} as unknown as FastifyRequest,
      reply as unknown as FastifyReply,
    );

    expect(sent).toEqual({ status: 500, body: { error: 'internal_error' } });
    expect(captured.records()).toContainEqual(
      expect.objectContaining({ level: 'error', msg: 'request failed', status: 500 }),
    );
  });
});
