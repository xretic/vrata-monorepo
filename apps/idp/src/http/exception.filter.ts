// SPDX-License-Identifier: Apache-2.0
// Global exception filter: every error response is `{ "error": "<code>", "request_id": "…" }`
// with a fixed code per status. Exception messages, stacks and parser details never reach the
// client (threat model
// TB2 "verbose errors"); 5xx are logged through the redacting logger (SEC-DATA-03).

import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Logger } from '@vrata/logger';
import type { FastifyReply } from 'fastify';

const ERROR_CODES: Readonly<Record<number, string>> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  406: 'not_acceptable',
  408: 'request_timeout',
  413: 'payload_too_large',
  414: 'uri_too_long',
  415: 'unsupported_media_type',
  429: 'rate_limited',
  503: 'unavailable',
};

/** Stable error code for a status; unknown 4xx are `bad_request`, other 5xx `internal_error`. */
export function errorCodeFor(status: number): string {
  return ERROR_CODES[status] ?? (status < 500 ? 'bad_request' : 'internal_error');
}

function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    // An HttpException built with a non-error status is a bug; answer it as one.
    return status >= 400 && status <= 599 ? status : 500;
  }
  return 500;
}

@Catch()
export class UniformErrorFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const status = statusOf(exception);

    // The redacting logger hides credential-shaped values, not free text: exception messages
    // must never contain secrets (apps/idp/AGENTS.md). 4xx log the status only, because their
    // messages may quote the request URL.
    if (status >= 500) {
      this.logger.error({ err: exception, status }, 'request failed');
    } else {
      this.logger.debug({ status }, 'request rejected');
    }
    // Something may have written to the raw response already (oidc-provider via middie later).
    if (reply.sent || reply.raw.headersSent) return;
    // The request ID lets a user quote the failure to support without any detail of it. The
    // type is explicit: a handler may have set another one (`@Header`) before it threw, and
    // Fastify refuses to serialize an object under a non-JSON type.
    void reply
      .status(status)
      .type('application/json; charset=utf-8')
      .send({ error: errorCodeFor(status), request_id: reply.request.id });
  }
}
