// SPDX-License-Identifier: Apache-2.0
// GET /v1/me (B1.19): who the token belongs to and what it may do; the console shows it and uses
// `mfa` to ask for a step-up before offering writes.

import { Controller, Get } from '@nestjs/common';
import type { MeResponse } from '@vrata/contracts/admin';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { permissionsOf, SYSTEM_REALM } from '../auth/permissions.js';
import { InjectServices, userDetailsBody } from '../manage/http.js';
import type { AdminServices } from '../manage/services.js';

@Controller('me')
export class MeController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get()
	@AdminRoute('signed_in')
	async me(@Admin() admin: AdminPrincipal): Promise<MeResponse> {
		const account = await this.#services.getOwnAccount(admin.sub);
		return {
			sub: admin.sub,
			roles: [...admin.access.roles],
			permissions: [
				...permissionsOf(admin.access),
				...(admin.mayCreateRealms ? ['create_realms'] : []),
			],
			mfa: admin.mfa,
			account: account === undefined ? null : userDetailsBody(SYSTEM_REALM, account),
		};
	}
}
