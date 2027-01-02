// SPDX-License-Identifier: Apache-2.0
// /v1/me (B1.19): who the token belongs to, what they may do and what they are called; the console shows it and uses
// `mfa` to ask for a step-up before offering writes.

import { Body, Controller, ForbiddenException, Get, Put, Req } from '@nestjs/common';
import { ownProfileRequest, type MeResponse } from '@vrata/contracts/admin';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { permissionsOf, SYSTEM_REALM } from '../auth/permissions.js';
import { actorOf, InjectServices, parse, userDetailsBody } from '../manage/http.js';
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

	/** The caller's own name: the ID comes from the token. */
	@Put()
	@AdminRoute('signed_in')
	async rename(
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	): Promise<MeResponse> {
		const { displayName } = parse(ownProfileRequest, body);
		const result = await this.#services.renameOwnAccount(
			admin.sub,
			displayName,
			actorOf(admin, request),
		);
		if (!result) throw new ForbiddenException();
		return this.me(admin);
	}
}
