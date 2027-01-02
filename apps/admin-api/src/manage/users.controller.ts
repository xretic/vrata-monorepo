// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/users (B1.20, B3.3): search, read, change, disable/enable, revoke sessions.

import {
	Body,
	ConflictException,
	Controller,
	Delete,
	ForbiddenException,
	Get,
	HttpCode,
	NotFoundException,
	Param,
	Post,
	Put,
	Query,
	Req,
	Res,
	ServiceUnavailableException,
} from '@nestjs/common';
import {
	realmSlug,
	userIdParam,
	userPasswordRequest,
	userSearchQuery,
	userUpdateRequest,
	type weakPasswordResponse,
} from '@vrata/contracts/admin';
import type { UserCommandResult, UserRefusal } from '@vrata/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import {
	actorOf,
	InjectServices,
	organizationId,
	readPage,
	parse,
	realmId,
	userBody,
	userDetailsBody,
} from './http.js';
import type { AdminServices } from './services.js';

/** 403: the user has a role as high as one of the caller's (SEC-ORG-04), or is an administrator (SEC-AUTH-11). */
const refused = ({ reason }: UserRefusal) =>
	reason === 'forbidden' ? new ForbiddenException() : new NotFoundException();

function revoked(result: UserCommandResult) {
	if (!result.ok) throw refused(result);
	return { revoked: result.revoked };
}

const WEAK: z.infer<typeof weakPasswordResponse> = { error: 'weak_password' };

@Controller('realms/:realm/users')
export class UsersController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get()
	@AdminRoute('view_users')
	async search(@Param('realm') realm: unknown, @Query() query: unknown) {
		const id = await realmId(this.#services, realm, realmSlug);
		const input = parse(userSearchQuery, query);
		return readPage(
			input.limit,
			(limit) => this.#services.searchUsers(id, { ...input, limit }),
			(user) => user.id,
			userBody(parse(realmSlug, realm)),
		);
	}

	@Get(':userId')
	@AdminRoute('view_users')
	async get(@Param('realm') realm: unknown, @Param('userId') userId: unknown) {
		const id = await realmId(this.#services, realm, realmSlug);
		const user = await this.#services.getUser(id, parse(userIdParam, userId));
		if (user === undefined) throw new NotFoundException();
		return userDetailsBody(parse(realmSlug, realm), user);
	}

	/** Name and address. Another address signs the user out. */
	@Put(':userId')
	@AdminRoute('manage_users')
	async update(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		const input = {
			...parse(userUpdateRequest, body),
			mayChangeAddress: admin.granted.has('manage_credentials'),
		};
		const result = await this.#services.updateUser(id, target, input, actorOf(admin, request));
		if (!result.ok)
			throw result.reason === 'email_taken'
				? new ConflictException()
				: refused({ ok: false, reason: result.reason });
		const user = await this.#services.getUser(id, target);
		if (user === undefined) throw new NotFoundException();
		return userDetailsBody(parse(realmSlug, realm), user);
	}

	/** The rules are those of registration (SEC-AUTH-02). Also signs the user out everywhere, and tells them. */
	@Put(':userId/password')
	@AdminRoute('manage_credentials')
	async setPassword(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	) {
		// SEC-AUTH-11: not for administrators; the job `recover-admin` is.
		const id = await organizationId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		const { password } = parse(userPasswordRequest, body);
		const result = await this.#services.setUserPassword(
			id,
			target,
			password,
			actorOf(admin, request),
		);
		if (result.ok) return { revoked: result.revoked };
		const { reason } = result;
		if (reason === 'weak') {
			void reply.status(422);
			return WEAK;
		}
		throw reason === 'busy'
			? new ServiceUnavailableException()
			: refused({ ok: false, reason });
	}

	/** For somebody who lost their authenticator app. */
	@Delete(':userId/mfa')
	@AdminRoute('manage_credentials')
	async removeFactors(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await organizationId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		return revoked(await this.#services.removeUserFactors(id, target, actorOf(admin, request)));
	}

	/** Also signs the user out everywhere. Nobody disables themselves (no locked-out owners). */
	@Post(':userId/disable')
	@HttpCode(200)
	@AdminRoute('manage_users')
	async disable(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		// UUIDs compare case-insensitively (in Postgres too): A-F must not slip past this check.
		if (target.toLowerCase() === admin.sub.toLowerCase()) throw new ConflictException();
		return revoked(
			await this.#services.setUserStatus(id, target, 'disabled', actorOf(admin, request)),
		);
	}

	@Post(':userId/enable')
	@HttpCode(200)
	@AdminRoute('manage_users')
	async enable(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		return revoked(
			await this.#services.setUserStatus(id, target, 'active', actorOf(admin, request)),
		);
	}

	@Post(':userId/revoke-sessions')
	@HttpCode(200)
	@AdminRoute('manage_users')
	async revokeSessions(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		const id = await realmId(this.#services, realm, realmSlug);
		const target = parse(userIdParam, userId);
		return revoked(
			await this.#services.revokeUserSessions(id, target, actorOf(admin, request)),
		);
	}
}
