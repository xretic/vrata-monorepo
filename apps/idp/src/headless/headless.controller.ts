// SPDX-License-Identifier: Apache-2.0
// Headless sign-in API on the public listener (B1.29, ADR-0022): /realms/{realm}/api/v1/*, called by
// the backends of sites. The realm is always the one of the authenticated client.

import {
	Body,
	Controller,
	HttpCode,
	Post,
	Res,
	Inject,
	UseFilters,
	UseGuards,
} from '@nestjs/common';
import {
	headlessSignInRequest,
	headlessTotpEnrollRequest,
	headlessTotpRequest,
	type HeadlessError,
	type HeadlessErrorCode,
	type HeadlessSecondFactor,
	type HeadlessSignedIn,
} from '@vrata/contracts/headless';
import type { TotpEnrollment } from '@vrata/contracts/interaction';
import type { FastifyReply } from 'fastify';
import { checkLimit, checkPassword, refusePassword } from '../authn/password-step.js';
import { INTERACTION_DEPS, type InteractionDeps } from '../interaction/services.js';
import { ACR, secondFactorDue } from '../oidc/mfa.js';
import { closeAuthSession, findAuthSession, openAuthSession } from './auth-session.js';
import { issueAuthorizationCode } from './authorization-code.js';
import {
	HeadlessClientGuard,
	InvalidClientFilter,
	Site,
	type HeadlessSite,
} from './client.guard.js';

function fail(reply: FastifyReply, status: number, error: HeadlessErrorCode): HeadlessError {
	void reply.status(status);
	return { error };
}

/** What the authorization endpoint would grant: `scope` of the client, if set, is the limit. */
function mayAsk(client: HeadlessSite['client'], scope: string): boolean {
	const asked = scope.split(' ');
	if (asked.includes('offline_access') && client.grantTypes?.includes('refresh_token') !== true)
		return false;
	const allowed = client.scope?.split(' ');
	return allowed === undefined || asked.every((item) => allowed.includes(item));
}

/** Who asks, for limits and the audit log. The User-Agent is the one of the site's server: not used. */
const fromSite = ({ realm, client }: HeadlessSite, ip: string) => ({
	realmId: realm.realmId,
	clientId: client.clientId,
	ip,
	headless: true as const,
});

@Controller('realms/:realm/api/v1')
@UseGuards(HeadlessClientGuard)
@UseFilters(InvalidClientFilter)
export class HeadlessController {
	readonly #deps: InteractionDeps;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#deps = deps;
	}

	@Post('sign-in')
	@HttpCode(200)
	async signIn(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<HeadlessSignedIn | HeadlessSecondFactor | HeadlessError> {
		const { realm, client } = site;
		if (client.grantTypes?.includes('authorization_code') !== true)
			return fail(reply, 400, 'unauthorized_client');
		const input = headlessSignInRequest.safeParse(body);
		if (!input.success || !mayAsk(client, input.data.scope))
			return fail(reply, 400, 'invalid_request');

		const { scope, code_challenge: codeChallenge, user_ip: ip } = input.data;
		const result = await checkPassword(this.#deps, input.data, fromSite(site, ip));
		if (!result.ok) return refusePassword(reply, result);
		const { userId: accountId, signedInAt } = result;
		const signedIn = { accountId, signedInAt, scope, codeChallenge };
		const secondFactor =
			realm.mfa &&
			(await secondFactorDue(
				realm.mfa,
				accountId,
				client.defaultAcrValues?.includes(ACR.mfa) === true,
			));
		if (secondFactor !== undefined) {
			const session = await openAuthSession(site, { ...signedIn, secondFactor });
			void reply.status(403);
			return {
				error: 'insufficient_authorization',
				auth_session: session,
				second_factor: secondFactor,
			};
		}
		const code = await issueAuthorizationCode(site, {
			...signedIn,
			amr: ['pwd'],
			acr: ACR.singleFactor,
		});
		return { authorization_code: code };
	}

	/** SEC-API-04: the only way from an `auth_session` to a code. */
	@Post('sign-in/totp')
	@HttpCode(200)
	async totp(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<HeadlessSignedIn | HeadlessError> {
		const input = headlessTotpRequest.safeParse(body);
		if (!input.success) return fail(reply, 400, 'invalid_request');
		const { auth_session: id, code: typed, user_ip: ip } = input.data;
		const refused = await checkLimit(this.#deps, 'totp', id, fromSite(site, ip));
		if (refused !== undefined) return refusePassword(reply, refused);
		const pending = await findAuthSession(site, id);
		if (pending === undefined) return fail(reply, 400, 'invalid_session');

		const { accountId, signedInAt, scope, codeChallenge } = pending;
		const result = await this.#deps.totp.attempt(
			site.realm.realmId,
			accountId,
			typed,
			signedInAt,
			{ ip, headlessClientId: site.client.clientId },
		);
		if (!result.ok) {
			if (result.reason === 'rate_limited') return fail(reply, 429, 'rate_limited');
			// The session stays: the user types the next code.
			if (result.reason === 'invalid_code') return fail(reply, 401, 'invalid_credentials');
			return fail(reply, 400, 'invalid_session');
		}
		// Two valid codes at the same moment must not give two sign-ins.
		if (!(await closeAuthSession(site, id))) return fail(reply, 400, 'invalid_session');
		const code = await issueAuthorizationCode(site, {
			accountId,
			signedInAt,
			scope,
			codeChallenge,
			amr: ['pwd', 'otp'],
			acr: ACR.mfa,
		});
		return { authorization_code: code };
	}

	/** Starts setting up an authenticator app; the first valid code at `sign-in/totp` confirms it. */
	@Post('sign-in/totp/enroll')
	@HttpCode(200)
	async enrollTotp(
		@Site() site: HeadlessSite,
		@Body() body: unknown,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<TotpEnrollment | HeadlessError> {
		const input = headlessTotpEnrollRequest.safeParse(body);
		if (!input.success) return fail(reply, 400, 'invalid_request');
		const { auth_session: id, user_ip: ip } = input.data;
		const refused = await checkLimit(this.#deps, 'totp', id, fromSite(site, ip));
		if (refused !== undefined) return refusePassword(reply, refused);
		const pending = await findAuthSession(site, id);
		// Somebody who has a factor must use it: a password alone never replaces it.
		if (pending?.secondFactor !== 'enroll') return fail(reply, 400, 'invalid_session');
		const { realm, realmId } = site.realm;
		const { accountId, signedInAt } = pending;
		const started = await this.#deps.totp.enroll(realmId, realm, accountId, signedInAt);
		if (!started.ok) return fail(reply, 400, 'invalid_session');
		return { secret: started.secret, uri: started.uri };
	}
}
