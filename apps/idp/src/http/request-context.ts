// SPDX-License-Identifier: Apache-2.0
// Per-request context: the request ID in a response header and in every log line written while
// the request is handled, and one log line per request with the route template (never the raw
// URL, whose query string carries codes and tokens: SEC-DATA-03).

import { requestLogFields, runWithLogContext, type Logger } from '@vrata/logger';
import type { FastifyInstance } from 'fastify';

/**
 * Docker probes the health routes every 10 s and Prometheus scrapes /metrics about as often;
 * their lines go to `debug` to keep `info` readable.
 */
const PROBE_ROUTES = new Set(['/healthz', '/readyz', '/metrics']);

export function registerRequestContext(instance: FastifyInstance, logger: Logger): void {
  // The rest of the request runs inside this context, body parsing included (Node.js 26
  // AsyncLocalStorage follows the stream callbacks; a test sends a POST body to prove it).
  instance.addHook('onRequest', (request, reply, done) => {
    void reply.header('x-request-id', request.id);
    runWithLogContext({ request_id: request.id }, done);
  });

  instance.addHook('onResponse', (request, reply, done) => {
    const fields = requestLogFields({
      method: request.method,
      routeTemplate: request.is404 ? undefined : request.routeOptions.url,
      statusCode: reply.statusCode,
      durationMs: reply.elapsedTime,
    });
    const level = PROBE_ROUTES.has(fields.route) ? 'debug' : 'info';
    logger[level]({ ...fields, request_id: request.id }, 'request completed');
    done();
  });
}
