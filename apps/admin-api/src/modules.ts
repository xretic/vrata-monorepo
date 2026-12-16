// SPDX-License-Identifier: Apache-2.0
// admin-api has one listener (:3001) on the internal network only: Caddy never routes to it
// (ADR-0009, SEC-NET-02). API routes live under /v1; health paths stay unprefixed.

import { Module, type DynamicModule } from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import { HealthModule } from '@vrata/server';
import { ADMIN_AUTH, AdminGuard, type AdminAuthDeps } from './auth/admin.guard.js';
import { MeController } from './me/me.controller.js';

/** Versioned management API; every controller uses AdminRoute (B1.19). */
@Module({})
class V1Module {
  static forRoot(auth: AdminAuthDeps): DynamicModule {
    return {
      module: V1Module,
      controllers: [MeController],
      providers: [AdminGuard, { provide: ADMIN_AUTH, useValue: auth }],
    };
  }
}

@Module({})
export class AdminApiModule {
  /** Without `auth` only health is served: no API route can exist without its guard. */
  static forRoot(contributors: readonly HealthContributor[], auth?: AdminAuthDeps): DynamicModule {
    return {
      module: AdminApiModule,
      imports: [
        HealthModule.forRoot(contributors),
        ...(auth === undefined ? [] : [V1Module.forRoot(auth)]),
      ],
    };
  }
}
