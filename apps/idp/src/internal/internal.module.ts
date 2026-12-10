// SPDX-License-Identifier: Apache-2.0
// Module graph of the internal listener (INTERNAL_PORT, never routed by Caddy): health,
// readiness, metrics, later the account API.

import { Module, type DynamicModule } from '@nestjs/common';
import { coreProviders, TELEMETRY, type CoreServices } from '../core/core.js';
import { HealthController } from '../health/health.controller.js';
import { MetricsController } from '../health/metrics.controller.js';

@Module({})
export class InternalModule {
  static forRoot(core: CoreServices): DynamicModule {
    return {
      module: InternalModule,
      controllers: [HealthController, MetricsController],
      // Telemetry only here: nothing on the public listener may read the metrics.
      providers: [...coreProviders(core), { provide: TELEMETRY, useValue: core.telemetry }],
    };
  }
}
