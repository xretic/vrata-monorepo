// SPDX-License-Identifier: Apache-2.0
// Module graph of the public listener (PORT, behind Caddy): OIDC endpoints (B1.7) and the
// interaction API. OpsModule (health, readiness, metrics) is never imported here (SEC-NET-02).

import { Module, type DynamicModule } from '@nestjs/common';
import { coreProviders, type ServiceCore } from '@vrata/server-kit';

@Module({})
export class PublicModule {
  static forRoot(core: ServiceCore): DynamicModule {
    return { module: PublicModule, providers: coreProviders(core) };
  }
}
