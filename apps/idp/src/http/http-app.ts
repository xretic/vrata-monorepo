// SPDX-License-Identifier: Apache-2.0
// Creates one NestJS application on its own Fastify instance, with the settings both listeners
// share: strict parsing, limits, timeouts, security headers, `no-store`, uniform errors.

import helmet from '@fastify/helmet';
import type { DynamicModule, Type } from '@nestjs/common';
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface.js';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { requestLogFields, type Logger } from '@vrata/logger';
import { LogController, type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';
import { errorCodeFor, UniformErrorFilter } from './exception.filter.js';
import { NestLogger } from './nest-logger.js';
import { registerRequestContext } from './request-context.js';

export interface HttpAppOptions {
  readonly logger: Logger;
  /** From VRATA_TRUSTED_PROXY_CIDRS; empty means forwarded headers are never trusted. */
  readonly trustedProxyCidrs: readonly string[];
  /** One generator per process (createRequestIdGenerator), shared by both listeners. */
  readonly nextRequestId: () => string;
}

/** OIDC requests, PAR and request objects fit easily; anything larger is not ours. */
const BODY_LIMIT_BYTES = 128 * 1024;

/**
 * Fastify server options. Values are documented in node_modules/fastify/docs/Reference/Server.md
 * for the installed version.
 */
export function fastifyOptions({ logger, trustedProxyCidrs, nextRequestId }: HttpAppOptions) {
  return {
    // Fastify's request log writes the raw URL, query string included, and query strings
    // carry authorization codes and tokens (SEC-DATA-03). Requests are logged by route
    // template instead (B0.4a2).
    logger: false,
    logController: new LogController({ disableRequestLogging: true }),
    // The request ID never comes from the request (request-id.ts).
    requestIdHeader: false as const,
    genReqId: nextRequestId,
    // Forwarded headers count only from the reverse proxy network (SEC-NET-04).
    trustProxy: trustedProxyCidrs.length > 0 ? [...trustedProxyCidrs] : false,
    // Already Fastify's defaults; stated so a future default change cannot weaken them.
    onProtoPoisoning: 'error' as const,
    onConstructorPoisoning: 'error' as const,
    bodyLimit: BODY_LIMIT_BYTES,
    // Defence in depth behind Caddy's own timeouts (threat model TB2, slowloris): a whole
    // request may take 30 s, and Node.js derives its header timeout from it. No
    // `connectionTimeout`: it is socket inactivity, which also runs while a handler works,
    // so it would cut slow requests before this limit.
    requestTimeout: 30_000,
    // Longer than Caddy's idle upstream keep-alive (2 min), so Caddy closes idle connections
    // first and never reuses one Node.js is closing.
    keepAliveTimeout: 130_000,
    return503OnClosing: true,
    frameworkErrors: routerErrorHandler(logger),
  };
}

/**
 * Headers for responses that skip every hook. Mirrors helmet and the `no-store` hook for a
 * JSON error body; HSTS and Permissions-Policy come from Caddy.
 */
const BARE_ERROR_HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

/**
 * The router rejects a malformed URL (400) or an over-long route parameter (414) before any
 * hook, helmet or the Nest filter runs. Fastify's default answer echoes the URL, query string
 * included, so answer with the uniform body instead.
 */
function routerErrorHandler(logger: Logger) {
  return (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    const raw = error.statusCode ?? 500;
    const status = raw >= 400 && raw <= 599 ? raw : 500;
    // Same rule as the exception filter: server faults are logged, client errors are not
    // (their message quotes the URL).
    if (status >= 500)
      logger.error({ err: error, status, request_id: request.id }, 'request failed');
    void reply
      .code(status)
      .headers({ ...BARE_ERROR_HEADERS, 'x-request-id': request.id })
      .send({ error: errorCodeFor(status), request_id: request.id });
    // No hook runs on this path, so the request line is written here (route `(unmatched)`).
    const fields = requestLogFields({
      method: request.method,
      routeTemplate: undefined,
      statusCode: status,
      durationMs: reply.elapsedTime,
    });
    logger.info({ ...fields, request_id: request.id }, 'request completed');
  };
}

/**
 * Security headers for JSON responses (SEC-WEB-02), matching what Caddy sets at the edge so
 * the two never disagree. Pages rendered by oidc-provider get the SEC-WEB-01 policy in B1.7.
 */
const HELMET_OPTIONS = {
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
    },
  },
  strictTransportSecurity: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: 'no-referrer' as const },
  xFrameOptions: { action: 'deny' as const },
};

export async function createHttpApp(
  module: Type | DynamicModule,
  options: HttpAppOptions,
): Promise<NestFastifyApplication> {
  // Nest declares its options as a class, so build a real instance of it.
  const appOptions = new NestApplicationContextOptions();
  appOptions.logger = new NestLogger(options.logger);
  // A wiring error rejects here instead of killing the process, so bootstrap can log it and
  // clean up.
  appOptions.abortOnError = false;
  const app = await NestFactory.create(
    module,
    new FastifyAdapter(fastifyOptions(options)),
    appOptions,
  );
  await app.register(helmet, HELMET_OPTIONS);
  const instance = app.getHttpAdapter().getInstance();
  registerRequestContext(instance, options.logger);
  // Auth and API responses must not be cached (SEC-WEB-03); a handler may still set its own.
  instance.addHook('onSend', async (_request, reply) => {
    if (!reply.hasHeader('cache-control')) void reply.header('cache-control', 'no-store');
  });
  app.useGlobalFilters(new UniformErrorFilter(options.logger));
  return app;
}
