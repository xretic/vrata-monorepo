// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/members and /invitations (B1.34, ADR-0024): who works in an organization.

import {
	Body,
	ConflictException,
	Controller,
	Delete,
	ForbiddenException,
	Get,
	HttpCode,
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
	invitationCreateRequest,
	invitationIdParam,
	memberPageQuery,
	realmSlug,
	rolesUpdateRequest,
	userIdParam,
} from '@vrata/contracts/admin';
import type { MemberResult } from '@vrata/db';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import {
	actorOf,
	InjectServices,
	invitationBody,
	memberBody,
	organizationId,
	parse,
	readPage,
} from './http.js';
import type { AdminServices } from './services.js';

const DONE = { result: 'done' } as const;

function done(result: MemberResult) {
	if (result.ok) return DONE;
	// Not for somebody who stands this high (SEC-ORG-04), or allowed when the request came in and not any more.
	if (result.reason === 'forbidden') throw new ForbiddenException();
	// The last owner cannot go: nobody could invite the next one.
	throw result.reason === 'last_owner' ? new ConflictException() : new NotFoundException();
}

@Controller('realms/:realm')
export class MembersController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get('members')
	@AdminRoute('read')
	async list(@Param('realm') realm: unknown, @Query() query: unknown) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const page = parse(memberPageQuery, query);
		return readPage(
			page.limit,
			(limit) => this.#services.listMembers(id, { ...page, limit }),
			(member) => member.userId,
			memberBody,
		);
	}

	@Put('members/:userId')
	@AdminRoute('manage_members')
	async change(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		const { roles } = parse(rolesUpdateRequest, body);
		return done(
			await this.#services.setMemberRoles(id, target, roles, actorOf(admin, request)),
		);
	}

	@Delete('members/:userId')
	@AdminRoute('manage_members')
	async remove(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		return done(await this.#services.removeMember(id, target, actorOf(admin, request)));
	}

	/** Anybody may go; it needs no permission to manage others. */
	@Post('leave')
	@HttpCode(200)
	@AdminRoute('read')
	async leave(
		@Param('realm') realm: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		return done(await this.#services.removeMember(id, admin.sub, actorOf(admin, request)));
	}

	@Get('invitations')
	@AdminRoute('manage_members')
	async invitations(@Param('realm') realm: unknown) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const items = await this.#services.listInvitations(id);
		return { items: items.map(invitationBody), next: null };
	}

	/** Says nothing about whether the address has an account. */
	@Post('invitations')
	@AdminRoute('manage_members')
	async invite(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const { email, role: roleId } = parse(invitationCreateRequest, body);
		const input = { email, roleId };
		const result = await this.#services.createInvitation(id, input, actorOf(admin, request));
		if (result.ok) return invitationBody(result.invitation);
		if (result.reason === 'forbidden') throw new ForbiddenException();
		if (result.reason === 'already_member') throw new ConflictException();
		throw new HttpException('', HttpStatus.TOO_MANY_REQUESTS);
	}

	@Delete('invitations/:invitationId')
	@AdminRoute('manage_members')
	async withdraw(
		@Param('realm') realm: unknown,
		@Param('invitationId') invitationId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const target = parse(invitationIdParam, invitationId);
		return done(await this.#services.withdrawInvitation(id, target, actorOf(admin, request)));
	}
}
