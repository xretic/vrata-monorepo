// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/roles (ADR-0026): the roles of an organization, its groups of roles and their order. The guard
// asks for `manage_roles`; how high the caller stands is checked with the change itself (SEC-ORG-04).

import {
	Body,
	ConflictException,
	Controller,
	Delete,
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
	realmSlug,
	roleCreateRequest,
	roleIdParam,
	roleListQuery,
	roleOrderRequest,
	rolesUpdateRequest,
	roleUpdateRequest,
	userIdParam,
} from '@vrata/contracts/admin';
import type { RoleResult } from '@vrata/db';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { actorOf, InjectServices, organizationId, parse, roleBody } from './http.js';
import type { AdminServices } from './services.js';

function changed(result: RoleResult) {
	if (result.ok) return { id: result.id };
	if (result.reason === 'forbidden') throw new ForbiddenException();
	// A taken name, too many roles, or a list that somebody else has changed meanwhile.
	throw result.reason === 'not_found' ? new NotFoundException() : new ConflictException();
}

@Controller('realms/:realm')
export class RolesController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get('roles')
	@AdminRoute('read')
	async list(
		@Param('realm') realm: unknown,
		@Query() query: unknown,
		@Admin() admin: AdminPrincipal,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const { about } = parse(roleListQuery, query);
		const roles = await this.#services.listRoles(id, admin.sub, about);
		return { items: roles.map(roleBody), next: null };
	}

	@Post('roles')
	@AdminRoute('manage_roles')
	async create(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const input = parse(roleCreateRequest, body);
		return changed(await this.#services.createRole(id, input, actorOf(admin, request)));
	}

	@Put('roles/:roleId')
	@AdminRoute('manage_roles')
	async update(
		@Param('realm') realm: unknown,
		@Param('roleId') roleId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const role = parse(roleIdParam, roleId);
		const input = parse(roleUpdateRequest, body);
		return changed(await this.#services.updateRole(id, role, input, actorOf(admin, request)));
	}

	@Delete('roles/:roleId')
	@AdminRoute('manage_roles')
	async remove(
		@Param('realm') realm: unknown,
		@Param('roleId') roleId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const role = parse(roleIdParam, roleId);
		return changed(await this.#services.deleteRole(id, role, actorOf(admin, request)));
	}

	@Put('role-order')
	@AdminRoute('manage_roles')
	async arrange(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const { roles, moved } = parse(roleOrderRequest, body);
		const actor = actorOf(admin, request);
		return changed(await this.#services.arrangeRoles(id, roles, moved, actor));
	}

	/** Of a user of the sites; the team is under /members. */
	@Put('users/:userId/roles')
	@AdminRoute('manage_users')
	async give(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const user = parse(userIdParam, userId);
		const { roles } = parse(rolesUpdateRequest, body);
		const actor = actorOf(admin, request);
		const result = await this.#services.setUserRoles(id, user, roles, actor);
		if (result.ok) return { result: 'done' };
		throw result.reason === 'forbidden' ? new ForbiddenException() : new NotFoundException();
	}
}
