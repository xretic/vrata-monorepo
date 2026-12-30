// SPDX-License-Identifier: Apache-2.0
// /v1/invitations (B1.34, ADR-0024): what organizations offer to the caller. SEC-ORG-02: an invitation belongs to
// whoever has the invited address as their verified one; everything else about it is a 404.

import { Controller, Get, HttpCode, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { invitationIdParam } from '@vrata/contracts/admin';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { actorOf, InjectServices, parse, receivedInvitationBody } from '../manage/http.js';
import type { AdminServices } from '../manage/services.js';

@Controller('invitations')
export class InvitationsController {
	readonly #services: AdminServices;

	constructor(@InjectServices() services: AdminServices) {
		this.#services = services;
	}

	@Get()
	@AdminRoute('signed_in')
	async list(@Admin() admin: AdminPrincipal) {
		const items = await this.#services.listInvitationsFor(admin.sub);
		return { items: items.map(receivedInvitationBody), next: null };
	}

	@Post(':invitationId/accept')
	@HttpCode(200)
	@AdminRoute('signed_in')
	accept(
		@Param('invitationId') id: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#answer(id, 'accepted', admin, request);
	}

	@Post(':invitationId/decline')
	@HttpCode(200)
	@AdminRoute('signed_in')
	decline(
		@Param('invitationId') id: unknown,
		@Admin() admin: AdminPrincipal,
		@Req() request: FastifyRequest,
	) {
		return this.#answer(id, 'declined', admin, request);
	}

	async #answer(
		id: unknown,
		answer: 'accepted' | 'declined',
		admin: AdminPrincipal,
		request: FastifyRequest,
	) {
		const result = await this.#services.answerInvitation(
			parse(invitationIdParam, id),
			answer,
			actorOf(admin, request),
		);
		if (!result.ok) throw new NotFoundException();
		return { realm: result.realm };
	}
}
