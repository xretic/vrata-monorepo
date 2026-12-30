// SPDX-License-Identifier: Apache-2.0
// /v1/realms (B1.27): the organizations of this installation (ADR-0022).

import { Body, ConflictException, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { realmCreateRequest, realmPageQuery } from '@vrata/contracts/admin';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { actorOf, InjectServices, parse, readPage, realmBody } from './http.js';
import type { AdminServices } from './services.js';

@Controller('realms')
export class RealmsController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get()
	@AdminRoute('read')
	list(@Query() query: unknown) {
		const page = parse(realmPageQuery, query);
		return readPage(
			page.limit,
			(limit) => this.#services.listRealms({ ...page, limit }),
			(realm) => realm.slug,
			realmBody,
		);
	}

	/** Never the `system` realm: the contract reserves its slug, only the bootstrap CLI creates it. */
	@Post()
	@AdminRoute('write')
	async create(
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const input = parse(realmCreateRequest, body);
		const result = await this.#services.createRealm(input, actorOf(admin, request));
		if (!result.ok) throw new ConflictException();
		return realmBody(result.realm);
	}
}
