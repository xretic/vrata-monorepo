// SPDX-License-Identifier: Apache-2.0
// Module graph of the worker's only listener (:3002, internal network only, never routed by
// Caddy): health, readiness and metrics. Queue consumers (B1.17, B1.18) are not HTTP routes;
// the worker serves no other endpoint.

import { Module, type DynamicModule } from '@nestjs/common';
import { OpsModule, type ServiceCore } from '@vrata/server-kit';

@Module({})
export class WorkerModule {
  static forRoot(core: ServiceCore): DynamicModule {
    return { module: WorkerModule, imports: [OpsModule.forRoot(core)] };
  }
}
