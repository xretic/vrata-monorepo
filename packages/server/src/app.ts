// SPDX-License-Identifier: Apache-2.0
// One NestJS application on Fastify with the shared hardening: redacting JSON logs, bare error
// codes, security headers, `no-store`, request log lines (SEC-DATA-03, SEC-WEB-02/03).

import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { randomToken } from '@vrata/crypto';
import type { Logger } from '@vrata/logger';
import { errorBody, PublicErrorFilter } from './exception.filter.js';
import { HEALTH_PATHS } from './health.js';
import { NestPinoLogger } from './nest-logger.js';
import { applyHttpSecurity } from './security.js';

/** Request bodies are small JSON documents and form posts. */
const DEFAULT_BODY_LIMIT_BYTES = 64 * 1024;

const REQUEST_ID_BYTES = 16;

/** Time to receive a whole request; Fastify has no limit by default (slow-body attacks). */
const REQUEST_TIMEOUT_MS = 30_000;

export interface ServiceAppOptions {
  /** Reverse proxies whose forwarded headers are trusted (SEC-NET-04); empty = none. */
  readonly trustedProxyCidrs: readonly string[];
  readonly bodyLimitBytes?: number;
  /** Version prefix for API routes, for example `v1` (admin-api). Health paths stay unprefixed. */
  readonly routePrefix?: string;
  /**
   * Adds Fastify hooks after the hardening hooks and before initialisation, for handlers that
   * must run ahead of body parsing (the idp mounts oidc-provider this way).
   */
  readonly configure?: (fastify: FastifyInstance) => void;
}

export type ServiceModule = Parameters<typeof NestFactory.create>[0];

/** Builds and initialises the application without listening. */
export async function createServiceApp(
  module: ServiceModule,
  options: ServiceAppOptions,
  logger: Logger,
): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    trustProxy: options.trustedProxyCidrs.length > 0 ? [...options.trustedProxyCidrs] : false,
    bodyLimit: options.bodyLimitBytes ?? DEFAULT_BODY_LIMIT_BYTES,
    requestTimeout: REQUEST_TIMEOUT_MS,
    // Node's own default is 60 s, longer than the limit above that it is part of.
    http: { headersTimeout: REQUEST_TIMEOUT_MS },
    // Requests are logged once, by the onResponse hook, through the redacting logger.
    logger: false,
    // Fastify counts from `req-1` in every process: the same ID would name unrelated requests in
    // the logs and in the audit trail after a restart or on another replica.
    genReqId: () => randomToken(REQUEST_ID_BYTES),
    // A URL the router cannot decode (`/%E0%A4%A`) never reaches the hooks or the filter, and
    // Fastify's own answer repeats it.
    frameworkErrors: (_error: unknown, _request: unknown, reply: FastifyReply) => {
      void reply
        .status(400)
        .headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        .send(errorBody(400));
    },
    // Answer 503 to new requests while closing (graceful shutdown).
    return503OnClosing: true,
  });
  // Framework logs go through the redacting JSON logger (SEC-DATA-03). Set globally rather than
  // per app: Nest types its per-app options as a class instance, which lint rightly refuses to
  // fake. An invalid module graph still stops the process (Nest's default abortOnError).
  NestLogger.overrideLogger(new NestPinoLogger(logger));
  const app = await NestFactory.create<NestFastifyApplication>(module, adapter);
  if (options.routePrefix !== undefined) {
    app.setGlobalPrefix(options.routePrefix, { exclude: [...HEALTH_PATHS] });
  }
  app.useGlobalFilters(new PublicErrorFilter(logger));
  await applyHttpSecurity(app, logger);
  options.configure?.(app.getHttpAdapter().getInstance());
  await app.init();
  return app;
}
