// SPDX-License-Identifier: Apache-2.0
// Module graphs of the two listeners. They share nothing at runtime except what bootstrap passes
// in, so a route can never end up on the wrong listener by being imported twice.

import { Module, type DynamicModule } from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import { HealthModule } from '@vrata/server';

/** Public listener (:3000): OIDC endpoints and the interaction API arrive in Phase 1. */
@Module({})
export class PublicModule {}

/** Internal listener (:3010): health, readiness, metrics (SEC-NET-02); account API later. */
@Module({})
export class InternalModule {
  static forRoot(contributors: readonly HealthContributor[]): DynamicModule {
    return { module: InternalModule, imports: [HealthModule.forRoot(contributors)] };
  }
}
