// SPDX-License-Identifier: Apache-2.0
// /v1/realms (B1.27, B1.34): the organizations of the caller; an operator sees every one (ADR-0022, ADR-0024).

import {
	Body,
	ConflictException,
	Controller,
	ForbiddenException,
	Get,
	HttpException,
	HttpStatus,
	NotFoundException,
	Param,
	Post,
	Put,
	Query,
	Req,
} from '@nestjs/common';
import {
	realmCreateRequest,
	realmPageQuery,
	realmSlug,
	realmUpdateRequest,
} from '@vrata/contracts/admin';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { permissionsOf, type Permission } from '../auth/permissions.js';
import { actorOf, InjectServices, organizationId, parse, readPage, realmBody } from './http.js';
import type { AdminServices } from './services.js';

/** By people who are not operators, ever: nothing deletes an organization, so its name stays taken. */
const MAX_CREATED = 3;

const operatorMay = ({ access }: AdminPrincipal, permission: Permission) =>
	permissionsOf({ roles: access.roles }).has(permission);

@Controller('realms')
export class RealmsController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get()
	@AdminRoute('signed_in')
	list(@Query() query: unknown, @Admin() admin: AdminPrincipal) {
		const page = parse(realmPageQuery, query);
		return readPage(
			page.limit,
			(limit) =>
				this.#services.listRealms({
					...page,
					limit,
					memberId: admin.sub,
					onlyTheirs: !operatorMay(admin, 'read'),
				}),
			(realm) => realm.slug,
			(realm) => realmBody(realm, admin),
		);
	}

	@Get(':realm')
	@AdminRoute('read')
	async get(@Param('realm') realm: unknown, @Admin() admin: AdminPrincipal) {
		return this.#read(parse(realmSlug, realm), admin);
	}

	/** Name, language of the e-mails, registration. `system` belongs to the installation. */
	@Put(':realm')
	@AdminRoute('manage_organization')
	async update(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const slug = parse(realmSlug, realm);
		const input = parse(realmUpdateRequest, body);
		if (!(await this.#services.updateRealm(id, slug, input, actorOf(admin, request))))
			throw new NotFoundException();
		return this.#read(slug, admin);
	}

	async #read(slug: string, admin: AdminPrincipal) {
		const [found] = await this.#services.listRealms({
			limit: 1,
			slug,
			memberId: admin.sub,
			onlyTheirs: !operatorMay(admin, 'read'),
		});
		if (found === undefined) throw new NotFoundException();
		return realmBody(found, admin);
	}

	/**
	 * The caller becomes the owner. Never the `system` realm: the contract reserves its slug, only the
	 * bootstrap CLI creates it.
	 */
	@Post()
	@AdminRoute('signed_in')
	async create(
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		if (!admin.mayCreateRealms) throw new ForbiddenException();
		const result = await this.#services.createRealm(
			parse(realmCreateRequest, body),
			actorOf(admin, request),
			operatorMay(admin, 'manage_organization') ? undefined : MAX_CREATED,
		);
		if (result.ok) return this.#read(result.realm.slug, admin);
		if (result.reason === 'slug_taken') throw new ConflictException();
		throw new HttpException('', HttpStatus.TOO_MANY_REQUESTS);
	}
}
