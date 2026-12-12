// SPDX-License-Identifier: Apache-2.0
// Liveness, readiness and metrics. Only ever registered on a listener the edge cannot reach
// (SEC-NET-02); Caddy blocks the paths at the edge as well.

import { Controller, Get, HttpCode, Inject, Module, Res, type DynamicModule } from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import type { FastifyReply } from 'fastify';
import { PublicRoute } from './public-route.js';
import { checkReadiness, type ReadinessReport } from './readiness.js';

const HEALTH_CONTRIBUTORS = Symbol('HEALTH_CONTRIBUTORS');

/** Paths served by HealthController; never behind an API version prefix. */
export const HEALTH_PATHS = ['healthz', 'readyz', 'metrics'] as const;

// No guard: probes come from Docker and Prometheus on the internal network, which the edge
// cannot reach (SEC-NET-02). The bodies carry no configuration or infrastructure detail.
@PublicRoute()
@Controller()
class HealthController {
  readonly #contributors: readonly HealthContributor[];

  constructor(@Inject(HEALTH_CONTRIBUTORS) contributors: readonly HealthContributor[]) {
    this.#contributors = contributors;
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
   * Metrics are pushed over OTLP today (@vrata/logger). A Prometheus scrape endpoint needs the
   * Prometheus exporter, which is a separate dependency decision; until then the path answers
   * 501 on the internal listener only.
   */
  @Get('metrics')
  metrics(@Res({ passthrough: true }) reply: FastifyReply): { readonly error: string } {
    void reply.status(501);
    return { error: 'not_implemented' };
  }
}

/** Health routes for an internal listener; contributors come from the extension registry. */
@Module({})
export class HealthModule {
  static forRoot(contributors: readonly HealthContributor[]): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [{ provide: HEALTH_CONTRIBUTORS, useValue: contributors }],
    };
  }
}
