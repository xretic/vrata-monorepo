// SPDX-License-Identifier: Apache-2.0
// Operations endpoints: /healthz, /readyz and /metrics. Import it only into the module of an
// internal listener (never routed by Caddy), so a public listener has no such routes at all
// (SEC-NET-02, routing-and-origins.md).

import { Module, type DynamicModule } from '@nestjs/common';
import { coreProviders, TELEMETRY, type ServiceCore } from '../core.js';
import { HealthController } from './health.controller.js';
import { MetricsController } from './metrics.controller.js';

@Module({})
export class OpsModule {
  static forRoot(core: ServiceCore): DynamicModule {
    return {
      module: OpsModule,
      controllers: [HealthController, MetricsController],
      // Telemetry only here: nothing outside the internal listener may read the metrics.
      providers: [...coreProviders(core), { provide: TELEMETRY, useValue: core.telemetry }],
    };
  }
}
