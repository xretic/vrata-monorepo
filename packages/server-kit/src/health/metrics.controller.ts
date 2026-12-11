// SPDX-License-Identifier: Apache-2.0
// Prometheus scrape endpoint. Registered only through OpsModule on an internal listener, so a
// public listener has no such route at all (SEC-NET-02, routing-and-origins.md); Caddy also
// answers 404 for /metrics.

import { Controller, Get, Inject, Res } from '@nestjs/common';
import { PROMETHEUS_CONTENT_TYPE, type Telemetry } from '@vrata/logger';
import type { FastifyReply } from 'fastify';
import { TELEMETRY } from '../core.js';
import { Public } from '../http/public.decorator.js';

@Controller()
export class MetricsController {
  constructor(@Inject(TELEMETRY) private readonly telemetry: Telemetry) {}

  // Public: Prometheus scrapes without credentials; internal listener only. A failed collection
  // throws and gets the uniform 500 body, never the collector's error text.
  @Public()
  @Get('metrics')
  async metrics(@Res({ passthrough: true }) reply: FastifyReply): Promise<string> {
    const body = await this.telemetry.scrapeMetrics();
    // Set only on success, so an error response is never labelled as Prometheus text.
    void reply.type(PROMETHEUS_CONTENT_TYPE);
    return body;
  }
}
