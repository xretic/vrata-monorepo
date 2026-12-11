// SPDX-License-Identifier: Apache-2.0
// Module graph of the admin-api (one listener, :3001, internal network only; never routed by
// Caddy). Ops endpoints at the root, the management API under /v1 (B1.20).

import { Module, RequestMethod, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OpsModule, type ServiceCore } from '@vrata/server-kit';
import { DenyUnlessPublicGuard } from './auth/deny-unless-public.guard.js';

@Module({})
export class AdminApiModule {
  static forRoot(core: ServiceCore): DynamicModule {
    return {
      module: AdminApiModule,
      imports: [OpsModule.forRoot(core)],
      // Global: applies to every controller of this application, present and future.
      providers: [{ provide: APP_GUARD, useClass: DenyUnlessPublicGuard }],
    };
  }
}

/**
 * Every route gets the `/v1` prefix except the three ops routes, which compose and Prometheus
 * call at the root. A global prefix (not one per controller) means a new controller cannot
 * forget it. Nest matches the exclusions against route templates once, at startup, with
 * path-to-regexp defaults (case-insensitive, trailing slash ignored), and only for GET. The
 * prefix is routing, not access control: the guard decides by handler, never by path.
 */
export function configureAdminApiApp(app: NestFastifyApplication): void {
  app.setGlobalPrefix('v1', {
    exclude: ['healthz', 'readyz', 'metrics'].map((path) => ({
      path,
      method: RequestMethod.GET,
    })),
  });
}
