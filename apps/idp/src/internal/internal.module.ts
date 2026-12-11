// SPDX-License-Identifier: Apache-2.0
// Module graph of the internal listener (INTERNAL_PORT, never routed by Caddy): health,
// readiness, metrics, later the account API.

import { Module, type DynamicModule } from '@nestjs/common';
import { OpsModule, type ServiceCore } from '@vrata/server-kit';

@Module({})
export class InternalModule {
  static forRoot(core: ServiceCore): DynamicModule {
    return { module: InternalModule, imports: [OpsModule.forRoot(core)] };
  }
}
