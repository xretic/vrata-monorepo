// SPDX-License-Identifier: Apache-2.0
// Prometheus scrape endpoint. Registered only in InternalModule, so the public listener has no
// such route at all (SEC-NET-02, routing-and-origins.md); Caddy also answers 404 for /metrics.

import { Controller, Get, Header, Inject } from '@nestjs/common';
import { PROMETHEUS_CONTENT_TYPE, type Telemetry } from '@vrata/logger';
import { TELEMETRY } from '../core/core.js';
import { Public } from '../http/public.decorator.js';

@Controller()
export class MetricsController {
  constructor(@Inject(TELEMETRY) private readonly telemetry: Telemetry) {}

  // Public: Prometheus scrapes without credentials; internal listener only. A failed collection
  // throws and gets the uniform 500 body, never the collector's error text.
  @Public()
  @Get('metrics')
  @Header('Content-Type', PROMETHEUS_CONTENT_TYPE)
  metrics(): Promise<string> {
    return this.telemetry.scrapeMetrics();
  }
}
