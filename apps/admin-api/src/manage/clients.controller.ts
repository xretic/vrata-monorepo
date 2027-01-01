// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/clients (B1.20). Client secrets appear only in the answers to create and
// rotate (services.md: "shown once"); the list and get answers never contain one.

import {
	BadRequestException,
	Body,
	ConflictException,
	Controller,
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
	clientEmailLinksRequest,
	clientHeadlessRequest,
	clientIdParam,
	clientUpdateRequest,
	pageQuery,
	realmSlug,
} from '@vrata/contracts/admin';
import type { HeadlessChangeResult } from '@vrata/db';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { actorOf, clientBody, InjectServices, readPage, parse, realmId } from './http.js';
import type { AdminServices } from './services.js';

/**
 * The idp has the client_credentials grant switched off, and oidc-provider refuses a client whose
 * metadata names a grant it does not know: every sign-in of such a client would fail. Refused
 * here until the idp offers the grant.
 */
function refuseUnsupportedGrants(spec: { readonly grantTypes: readonly string[] }): void {
	if (spec.grantTypes.includes('client_credentials')) throw new BadRequestException();
}

/** 409: a public client, or a client of the `system` realm. */
function headlessChange(result: HeadlessChangeResult) {
	if (result.ok) return clientBody(result.client);
	if (result.reason === 'not_found') throw new NotFoundException();
	throw new ConflictException();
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
			clientBody,
		);
	}

	@Get(':clientId')
	@AdminRoute('read')
	async get(@Param('realm') realm: unknown, @Param('clientId') clientId: unknown) {
		const id = await realmId(this.#services, realm, realmSlug);
		const client = await this.#services.getClient(id, parse(clientIdParam, clientId));
		if (client === undefined) throw new NotFoundException();
		return clientBody(client);
	}

	@Post()
	@AdminRoute('write')
	async create(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const input = parse(clientCreateRequest, body);
		refuseUnsupportedGrants(input);
		const result = await this.#services.createClient(id, input, actorOf(admin, request));
		if (!result.ok) throw new ConflictException();
		return {
			client: clientBody(result.client),
			...(result.secret === undefined ? {} : { clientSecret: result.secret }),
		};
	}

	/** Replaces name, redirect URIs and grant types; type and secret stay. */
	@Put(':clientId')
	@AdminRoute('write')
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
		refuseUnsupportedGrants(spec);
		const client = await this.#services.updateClient(id, target, spec, actorOf(admin, request));
		if (client === undefined) throw new NotFoundException();
		return clientBody(client);
	}

	/** SEC-API-02: lets the client call the headless sign-in API (ADR-0022), or stops it. */
	@Put(':clientId/headless')
	@AdminRoute('write')
	async setHeadless(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(clientIdParam, clientId);
		const { enabled } = parse(clientHeadlessRequest, body);
		return headlessChange(
			await this.#services.setClientHeadless(id, target, enabled, actorOf(admin, request)),
		);
	}

	/** SEC-API-06: the pages of the site for the links in e-mails. */
	@Put(':clientId/email-links')
	@AdminRoute('write')
	async setEmailLinks(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(clientIdParam, clientId);
		const pages = parse(clientEmailLinksRequest, body);
		return headlessChange(
			await this.#services.setClientEmailLinks(id, target, pages, actorOf(admin, request)),
		);
	}

	@Post(':clientId/secret')
	@AdminRoute('write')
	async rotateSecret(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(clientIdParam, clientId);
		const result = await this.#services.rotateClientSecret(id, target, actorOf(admin, request));
		if (result.ok) return { clientSecret: result.secret };
		if (result.reason === 'not_found') throw new NotFoundException();
		// A public client has no secret to rotate.
		throw new ConflictException();
	}
}
