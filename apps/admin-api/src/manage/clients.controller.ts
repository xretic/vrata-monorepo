// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/clients (B1.20). Client secrets appear only in the answers to create and
// rotate (services.md: "shown once"); the list and get answers never contain one.

import {
	Body,
	ConflictException,
	Controller,
	ForbiddenException,
	Get,
	NotFoundException,
	Param,
	Post,
	Put,
	Query,
	Req,
} from '@nestjs/common';
import {
	clientCreateRequest,
	clientIdParam,
	clientUpdateRequest,
	pageQuery,
	realmSlug,
} from '@vrata/contracts/admin';
import type { ClientRefusal } from '@vrata/db';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { actorOf, clientBody, InjectServices, readPage, parse, realmId } from './http.js';
import type { AdminServices } from './services.js';

/** 409: the client of the console, which belongs to the configuration of the installation (ADR-0023). */
function refused({ reason }: ClientRefusal): Error {
	if (reason === 'forbidden') return new ForbiddenException();
	return reason === 'not_found' ? new NotFoundException() : new ConflictException();
}

@Controller('realms/:realm/clients')
export class ClientsController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get()
	@AdminRoute('read')
	async list(@Param('realm') realm: unknown, @Query() query: unknown) {
		const id = await realmId(this.#services, realm, realmSlug);
		const page = parse(pageQuery, query);
		return readPage(
			page.limit,
			(limit) => this.#services.listClients(id, { ...page, limit }),
			(client) => client.clientId,
			clientBody(parse(realmSlug, realm)),
		);
	}

	@Get(':clientId')
	@AdminRoute('read')
	async get(@Param('realm') realm: unknown, @Param('clientId') clientId: unknown) {
		const id = await realmId(this.#services, realm, realmSlug);
		const client = await this.#services.getClient(id, parse(clientIdParam, clientId));
		if (client === undefined) throw new NotFoundException();
		return clientBody(parse(realmSlug, realm))(client);
	}

	@Post()
	@AdminRoute('manage_applications')
	async create(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const input = parse(clientCreateRequest, body);
		const result = await this.#services.createClient(id, input, actorOf(admin, request));
		if (!result.ok)
			throw result.reason === 'forbidden'
				? new ForbiddenException()
				: new ConflictException();
		return {
			client: clientBody(parse(realmSlug, realm))(result.client),
			clientSecret: result.secret,
		};
	}

	/** Replaces the name and the pages for links in e-mails (SEC-API-06); the secret stays. */
	@Put(':clientId')
	@AdminRoute('manage_applications')
	async update(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(clientIdParam, clientId);
		const spec = parse(clientUpdateRequest, body);
		const result = await this.#services.updateClient(id, target, spec, actorOf(admin, request));
		if (!result.ok) throw refused(result);
		return clientBody(parse(realmSlug, realm))(result.client);
	}

	@Post(':clientId/secret')
	@AdminRoute('manage_applications')
	async rotateSecret(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(clientIdParam, clientId);
		const result = await this.#services.rotateClientSecret(id, target, actorOf(admin, request));
		if (!result.ok) throw refused(result);
		return { clientSecret: result.secret };
	}
}
