// SPDX-License-Identifier: Apache-2.0
// Module graph of the internal listener (INTERNAL_PORT, never routed by Caddy): health,
// readiness, later metrics and the account API.

import { Module, type DynamicModule } from '@nestjs/common';
import { coreProviders, type CoreServices } from '../core/core.js';
import { HealthController } from '../health/health.controller.js';

@Module({})
export class InternalModule {
  static forRoot(core: CoreServices): DynamicModule {
    return {
      module: InternalModule,
      controllers: [HealthController],
      providers: coreProviders(core),
    };
  }
}
