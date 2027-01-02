// SPDX-License-Identifier: Apache-2.0
// admin-api has one listener (:3001) on the internal network only: Caddy never routes to it
// (ADR-0009, SEC-NET-02). API routes live under /v1; health paths stay unprefixed.

import { Module, type DynamicModule } from '@nestjs/common';
import type { CapabilitiesResponse } from '@vrata/contracts/admin';
import type { HealthContributor } from '@vrata/extensions';
import { HealthModule, type MetricsSource } from '@vrata/server';
import { ADMIN_AUTH, AdminGuard } from './auth/admin.guard.js';
import { AuditController } from './manage/audit.controller.js';
import { AvatarsController } from './manage/avatars.controller.js';
import { CAPABILITIES, CapabilitiesController } from './manage/capabilities.controller.js';
import { ClientsController } from './manage/clients.controller.js';
import { ADMIN_SERVICES } from './manage/http.js';
import { MembersController } from './manage/members.controller.js';
import { RealmsController } from './manage/realms.controller.js';
import { RolesController } from './manage/roles.controller.js';
import { UsersController } from './manage/users.controller.js';
import { InvitationsController } from './me/invitations.controller.js';
import { MeController } from './me/me.controller.js';
import type { AdminApiDeps } from './runtime.js';

/** Versioned management API; every controller uses AdminRoute (B1.19). */
@Module({})
class V1Module {
	static forRoot(deps: AdminApiDeps, capabilities: CapabilitiesResponse): DynamicModule {
		return {
			module: V1Module,
			controllers: [
				MeController,
				CapabilitiesController,
				RealmsController,
				ClientsController,
				UsersController,
				AuditController,
				AvatarsController,
				RolesController,
				MembersController,
				InvitationsController,
			],
			providers: [
				AdminGuard,
				{ provide: ADMIN_AUTH, useValue: deps.auth },
				{ provide: ADMIN_SERVICES, useValue: deps.services },
				{ provide: CAPABILITIES, useValue: capabilities },
			],
		};
	}
}

@Module({})
export class AdminApiModule {
	/** Without `deps` only health is served: no API route can exist without its guard. */
	static forRoot(
		contributors: readonly HealthContributor[],
		metrics?: MetricsSource,
		v1?: { readonly deps: AdminApiDeps; readonly capabilities: CapabilitiesResponse },
	): DynamicModule {
		return {
			module: AdminApiModule,
			imports: [
				HealthModule.forRoot(contributors, metrics),
				...(v1 === undefined ? [] : [V1Module.forRoot(v1.deps, v1.capabilities)]),
			],
		};
	}
}
