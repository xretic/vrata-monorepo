// SPDX-License-Identifier: Apache-2.0
// Global exception filter. Clients get a short error code and nothing else: no message, no stack
// trace, no internal detail (SEC-DATA-03). Unexpected errors are logged server-side.

import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Logger } from '@vrata/logger';
import type { FastifyReply } from 'fastify';

/** Error codes the skeleton can return. Feature modules extend this list as they land. */
const CODES: Readonly<Record<number, string>> = {
  400: 'invalid_request',
  // B1.19: admin-api authentication; the reason travels in WWW-Authenticate, never the body.
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  // B1.20: admin-api, for example a client_id that is already taken.
  409: 'conflict',
  405: 'method_not_allowed',
  413: 'request_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
  503: 'service_unavailable',
};

export interface ErrorBody {
  readonly error: string;
}

/** Maps a status code to the public body. Unknown client errors collapse to `invalid_request`. */
export function errorBody(status: number): ErrorBody {
  const known = CODES[status];
  if (known !== undefined) return { error: known };
  return { error: status >= 500 ? 'server_error' : 'invalid_request' };
}

@Catch()
export class PublicErrorFilter implements ExceptionFilter {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) {
      // The logger redacts credentials in messages and stacks (SEC-DATA-03).
      this.#logger.error({ err: exception, status }, 'request failed');
    }
    void reply.status(status).send(errorBody(status));
  }
}
