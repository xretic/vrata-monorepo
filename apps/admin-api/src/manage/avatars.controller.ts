// SPDX-License-Identifier: Apache-2.0
// Pictures of organizations, applications, users and the caller (ADR-0025). Replaced and removed here, read by the
// console, which shows them to its people from its own address.

import {
	BadRequestException,
	Body,
	ConflictException,
	Controller,
	Delete,
	ForbiddenException,
	Get,
	NotFoundException,
	Param,
	Put,
	Req,
	Res,
} from '@nestjs/common';
import {
	avatarUploadRequest,
	clientIdParam,
	realmSlug,
	userIdParam,
	type AvatarResponse,
} from '@vrata/contracts/admin';
import type { AvatarOwner } from '@vrata/db';
import { allowCaching } from '@vrata/server';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { SYSTEM_REALM } from '../auth/permissions.js';
import { actorOf, avatarPath, InjectServices, parse, realmId } from './http.js';
import type { AdminServices } from './services.js';

/** The names are random and every picture gets a new one, so an answer never goes stale. */
const KEEP = 'private, max-age=86400, immutable';

const pictureIn = (body: unknown) =>
	new Uint8Array(Buffer.from(parse(avatarUploadRequest, body).image, 'base64'));
const user = (id: unknown): AvatarOwner => ({ type: 'user', id: parse(userIdParam, id) });
const client = (id: unknown): AvatarOwner => ({ type: 'client', id: parse(clientIdParam, id) });

@Controller()
export class AvatarsController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Put('realms/:realm/avatar')
	@AdminRoute('manage_organization')
	setOfRealm(
		@Param('realm') realm: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#change(realm, { type: 'realm' }, pictureIn(body), admin, request);
	}

	@Delete('realms/:realm/avatar')
	@AdminRoute('manage_organization')
	removeOfRealm(
		@Param('realm') realm: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#change(realm, { type: 'realm' }, null, admin, request);
	}

	@Put('realms/:realm/clients/:clientId/avatar')
	@AdminRoute('manage_applications')
	setOfClient(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#change(realm, client(clientId), pictureIn(body), admin, request);
	}

	@Delete('realms/:realm/clients/:clientId/avatar')
	@AdminRoute('manage_applications')
	removeOfClient(
		@Param('realm') realm: unknown,
		@Param('clientId') clientId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#change(realm, client(clientId), null, admin, request);
	}

	@Put('realms/:realm/users/:userId/avatar')
	@AdminRoute('manage_users')
	setOfUser(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Body() body: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#change(realm, user(userId), pictureIn(body), admin, request);
	}

	@Delete('realms/:realm/users/:userId/avatar')
	@AdminRoute('manage_users')
	removeOfUser(
		@Param('realm') realm: unknown,
		@Param('userId') userId: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#change(realm, user(userId), null, admin, request);
	}

	/** Of the caller and nobody else: the ID comes from the token. */
	@Put('me/avatar')
	@AdminRoute('signed_in')
	setOwn(@Body() body: unknown, @Admin() admin: AdminPrincipal, @Req() request: FastifyRequest) {
		return this.#change(SYSTEM_REALM, user(admin.sub), pictureIn(body), admin, request);
	}

	@Delete('me/avatar')
	@AdminRoute('signed_in')
	removeOwn(@Admin() admin: AdminPrincipal, @Req() request: FastifyRequest) {
		return this.#change(SYSTEM_REALM, user(admin.sub), null, admin, request);
	}

	/**
	 * For anybody who is signed in: the name has 256 random bits (SEC-FILE-03), and somebody who sees a person in
	 * the list of members may see their picture without any right in the realm `system`.
	 */
	@Get('avatars/:owner/:name')
	@AdminRoute('signed_in')
	async read(
		// Not `:realm`, which the guard reads as the organization that the caller needs a right in.
		@Param('owner') owner: unknown,
		@Param('name') name: string,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<Buffer> {
		const id = await realmId(this.#services, owner, realmSlug);
		const picture = await this.#services.readAvatar(id, name);
		if (picture === undefined) throw new NotFoundException();
		allowCaching(reply, KEEP);
		void reply.type(picture.contentType);
		return Buffer.from(picture.bytes);
	}

	async #change(
		realm: unknown,
		owner: AvatarOwner,
		picture: Uint8Array | null,
		admin: AdminPrincipal,
		request: FastifyRequest,
	): Promise<AvatarResponse> {
		const slug = parse(realmSlug, realm);
		const id = await realmId(this.#services, slug, realmSlug);
		const actor = actorOf(admin, request);
		const result = await this.#services.changeAvatar(id, owner, picture, actor);
		if (result.ok) return { avatar: avatarPath(slug, result.name) };
		if (result.reason === 'not_a_picture') throw new BadRequestException();
		if (result.reason === 'forbidden') throw new ForbiddenException();
		throw result.reason === 'not_found' ? new NotFoundException() : new ConflictException();
	}
}
