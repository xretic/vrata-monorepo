// SPDX-License-Identifier: Apache-2.0
// Registration, e-mail verification and password reset for the backends of sites (B1.31, ADR-0022).
// The services are the ones behind the login pages, so are the answers: a site learns from them no
// more about an account than a visitor of our page (SEC-AUTH-03). Every account is the one of the
// realm of the authenticated client (SEC-API-01).

import {
	Body,
	Controller,
	HttpCode,
	Inject,
	Post,
	Res,
	UseFilters,
	UseGuards,
} from '@nestjs/common';
import {
	headlessPasswordResetComplete,
	headlessPasswordResetRequest,
	headlessRegisterRequest,
	headlessVerifyEmailRequest,
	type HeadlessError,
} from '@vrata/contracts/headless';
import type {
	EmailVerified,
	PasswordChanged,
	RegisterAccepted,
	WeakPassword,
} from '@vrata/contracts/interaction';
import type { FastifyReply } from 'fastify';
import {
	checkLimit,
	PASSWORD_WORK_BUSY,
	refusePassword,
	withPasswordWork,
} from '../authn/password-step.js';
import { BUSY } from '../authn/work-limiter.js';
import { INTERACTION_DEPS, type InteractionDeps } from '../interaction/services.js';
import {
	HeadlessClientGuard,
	InvalidClientFilter,
	Site,
	type HeadlessSite,
} from './client.guard.js';
import { fail, fromSite, requestOf } from './answers.js';

function weak(reply: FastifyReply, reason: WeakPassword['reason']): WeakPassword {
	void reply.status(400);
	return { error: 'weak_password', reason };
}

/**
 * SEC-API-06: a mail with a link needs a page of the site. Older applications may have none. Checked before the
 * account is looked at, so the answer says nothing about it.
 */
const lacksPages = ({ client }: HeadlessSite) => client.metadata()['link_pages'] !== true;

@Controller('realms/:realm/api/v1')
@UseGuards(HeadlessClientGuard)
@UseFilters(InvalidClientFilter)
export class HeadlessAccountController {
	readonly #deps: InteractionDeps;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#deps = deps;
	}

	@Post('register')
	@HttpCode(200)
	async register(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<RegisterAccepted | WeakPassword | HeadlessError> {
		if (lacksPages(site)) return fail(reply, 400, 'unauthorized_client');
		const input = headlessRegisterRequest.safeParse(body);
		if (!input.success) return fail(reply, 400, 'invalid_request');
		const { email, password, user_ip: ip } = input.data;
		const { realmId, settings } = site.realm;
		const refused = await checkLimit(this.#deps, 'register', email, fromSite(site, ip));
		if (refused !== undefined) return refusePassword(reply, refused);
		const outcome = await withPasswordWork(this.#deps, () =>
			this.#deps.registration.register({
				realmId,
				settings,
				email,
				password,
				...requestOf(site, ip),
			}),
		);
		if (outcome === BUSY) return refusePassword(reply, PASSWORD_WORK_BUSY);
		if (outcome.ok) return { result: 'check_inbox' };
		if (outcome.reason === 'weak_password') return weak(reply, outcome.detail);
		// Registration is closed here (or the password policy is one an administrator must fix).
		return fail(reply, 404, 'not_found');
	}

	@Post('verify-email')
	@HttpCode(200)
	async verifyEmail(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<EmailVerified | HeadlessError> {
		const input = headlessVerifyEmailRequest.safeParse(body);
		if (!input.success) return fail(reply, 400, 'invalid_request');
		const { token, password, user_ip: ip } = input.data;
		const { realmId } = site.realm;
		const refused = await checkLimit(this.#deps, 'link', token, fromSite(site, ip));
		if (refused !== undefined) return refusePassword(reply, refused);
		const result = await withPasswordWork(this.#deps, () =>
			this.#deps.emailVerification.verify({
				realmId,
				token,
				password,
				request: requestOf(site, ip),
			}),
		);
		if (result === BUSY) return refusePassword(reply, PASSWORD_WORK_BUSY);
		if (result.ok) return { result: 'email_verified' };
		// SEC-AUTH-12: only somebody with a valid link gets this answer.
		if (result.reason === 'wrong_password') return fail(reply, 401, 'invalid_credentials');
		return fail(reply, 400, 'invalid_token');
	}

	@Post('password-reset/request')
	@HttpCode(200)
	async requestPasswordReset(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<RegisterAccepted | HeadlessError> {
		if (lacksPages(site)) return fail(reply, 400, 'unauthorized_client');
		const input = headlessPasswordResetRequest.safeParse(body);
		if (!input.success) return fail(reply, 400, 'invalid_request');
		const { email, user_ip: ip } = input.data;
		const refused = await checkLimit(this.#deps, 'reset', email, fromSite(site, ip));
		if (refused !== undefined) return refusePassword(reply, refused);
		await this.#deps.passwordReset.request(site.realm.realmId, email, requestOf(site, ip));
		return { result: 'check_inbox' };
	}

	@Post('password-reset/complete')
	@HttpCode(200)
	async completePasswordReset(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<PasswordChanged | WeakPassword | HeadlessError> {
		const input = headlessPasswordResetComplete.safeParse(body);
		if (!input.success) return fail(reply, 400, 'invalid_request');
		const { token, password, user_ip: ip } = input.data;
		const { realmId, settings } = site.realm;
		const refused = await checkLimit(this.#deps, 'link', token, fromSite(site, ip));
		if (refused !== undefined) return refusePassword(reply, refused);
		const outcome = await withPasswordWork(this.#deps, () =>
			this.#deps.passwordReset.complete({
				realmId,
				settings,
				token,
				password,
				request: requestOf(site, ip),
			}),
		);
		if (outcome === BUSY) return refusePassword(reply, PASSWORD_WORK_BUSY);
		if (outcome.ok) return { result: 'password_changed' };
		if (outcome.reason === 'weak_password') return weak(reply, outcome.detail);
		if (outcome.reason === 'invalid_token') return fail(reply, 400, 'invalid_token');
		return fail(reply, 404, 'not_found');
	}
}
