// SPDX-License-Identifier: Apache-2.0
// Module graph of the public listener (PORT, behind Caddy): OIDC endpoints (B1.7) and the
// interaction API. Health, readiness and metrics are never registered here (SEC-NET-02).

import { Module, type DynamicModule } from '@nestjs/common';
import { coreProviders, type CoreServices } from '../core/core.js';

@Module({})
export class PublicModule {
  static forRoot(core: CoreServices): DynamicModule {
    return { module: PublicModule, providers: coreProviders(core) };
  }
}
