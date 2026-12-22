// SPDX-License-Identifier: Apache-2.0
// Liveness, readiness and metrics. Only ever registered on a listener the edge cannot reach
// (SEC-NET-02); Caddy blocks the paths at the edge as well.

import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Module,
  NotFoundException,
  Res,
  type DynamicModule,
} from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import { PROMETHEUS_CONTENT_TYPE, type Telemetry } from '@vrata/logger';
import type { FastifyReply } from 'fastify';
import { PublicRoute } from './public-route.js';
import { checkReadiness, type ReadinessReport } from './readiness.js';

const HEALTH_CONTRIBUTORS = Symbol('HEALTH_CONTRIBUTORS');
const METRICS_SOURCE = Symbol('METRICS_SOURCE');

/** Where `/metrics` reads from: the service's telemetry (`runService`). */
export type MetricsSource = Pick<Telemetry, 'scrapeMetrics'>;

/** Paths served by HealthController; never behind an API version prefix. */
export const HEALTH_PATHS = ['healthz', 'readyz', 'metrics'] as const;

// No guard: probes come from Docker and Prometheus on the internal network, which the edge
// cannot reach (SEC-NET-02). The bodies carry no configuration or infrastructure detail.
@PublicRoute()
@Controller()
class HealthController {
  readonly #contributors: readonly HealthContributor[];
  readonly #metrics: MetricsSource | undefined;

  constructor(
    @Inject(HEALTH_CONTRIBUTORS) contributors: readonly HealthContributor[],
    @Inject(METRICS_SOURCE) source: { readonly metrics: MetricsSource | undefined },
  ) {
    this.#contributors = contributors;
    this.#metrics = source.metrics;
  }

  /** Liveness: the process answers. Never checks dependencies (a DB outage must not restart). */
  @Get('healthz')
  @HttpCode(200)
  healthz(): { readonly status: 'up' } {
    return { status: 'up' };
  }

  /** Readiness: 503 while any contributor is down, so the orchestrator holds traffic back. */
  @Get('readyz')
  async readyz(@Res({ passthrough: true }) reply: FastifyReply): Promise<ReadinessReport> {
    const report = await checkReadiness(this.#contributors);
    void reply.status(report.status === 'up' ? 200 : 503);
    return report;
  }

  /**
   * Prometheus scrape. A failed collection throws and gets the uniform 500 body, never the
   * collector's error text. Without telemetry (tests of the bare module) there is nothing to serve.
   */
  @Get('metrics')
  async metrics(@Res({ passthrough: true }) reply: FastifyReply): Promise<string> {
    if (this.#metrics === undefined) throw new NotFoundException();
    const body = await this.#metrics.scrapeMetrics();
    // Set only on success, so an error response is never labelled as Prometheus text.
    void reply.type(PROMETHEUS_CONTENT_TYPE);
    return body;
  }
}

/** Health routes for an internal listener; contributors come from the extension registry. */
@Module({})
export class HealthModule {
  static forRoot(
    contributors: readonly HealthContributor[],
    metrics?: MetricsSource,
  ): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [
        { provide: HEALTH_CONTRIBUTORS, useValue: contributors },
        { provide: METRICS_SOURCE, useValue: { metrics } },
      ],
    };
  }
}
