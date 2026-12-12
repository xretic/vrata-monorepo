// SPDX-License-Identifier: Apache-2.0
// HTTP hardening shared by both listeners: security headers (SEC-WEB-02), `no-store` on every
// response (SEC-WEB-03), request context for logs and one request log line per response.

import helmet from '@fastify/helmet';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { requestLogFields, runWithLogContext, type Logger } from '@vrata/logger';

/** HSTS max-age: two years (SEC-WEB-02). */
const HSTS_MAX_AGE_SECONDS = 63_072_000;

export async function applyHttpSecurity(
  app: NestFastifyApplication,
  logger: Logger,
): Promise<void> {
  await app.register(helmet, {
    // The idp serves JSON and protocol redirects, never HTML of its own: nothing may load.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
      },
    },
    hsts: { maxAge: HSTS_MAX_AGE_SECONDS, includeSubDomains: true, preload: true },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    frameguard: { action: 'deny' },
  });

  const fastify = app.getHttpAdapter().getInstance();

  // Every handler runs inside the request's log context (callback-style hook: the rest of the
  // request lifecycle continues inside `done`, so AsyncLocalStorage carries the context).
  fastify.addHook('onRequest', (request, _reply, done) => {
    runWithLogContext({ request_id: request.id }, done);
  });

  fastify.addHook('onSend', (_request, reply, payload, done) => {
    void reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  fastify.addHook('onResponse', (request, reply, done) => {
    logger.info(
      requestLogFields({
        method: request.method,
        // Route template only; unmatched paths are logged as `(unmatched)` (SEC-DATA-03).
        routeTemplate: request.routeOptions.url,
        statusCode: reply.statusCode,
        durationMs: reply.elapsedTime,
      }),
      'request',
    );
    done();
  });
}
