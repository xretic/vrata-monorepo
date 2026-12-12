// SPDX-License-Identifier: Apache-2.0
// admin-api has one listener (:3001) on the internal network only: Caddy never routes to it
// (ADR-0009, SEC-NET-02). API routes live under /v1; health paths stay unprefixed.

import { Module, type DynamicModule } from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import { HealthModule } from '@vrata/server';

/** Versioned management API. Realms, clients, users and keys arrive with B1.19–B1.20. */
@Module({})
class V1Module {}

@Module({})
export class AdminApiModule {
  static forRoot(contributors: readonly HealthContributor[]): DynamicModule {
    return { module: AdminApiModule, imports: [HealthModule.forRoot(contributors), V1Module] };
  }
}
