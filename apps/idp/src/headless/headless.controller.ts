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
	type HeadlessError,
	type HeadlessErrorCode,
	type HeadlessSignedIn,
} from '@vrata/contracts/headless';
import type { FastifyReply } from 'fastify';
import { checkPassword, refusePassword } from '../authn/password-step.js';
import { INTERACTION_DEPS, type InteractionDeps } from '../interaction/services.js';
import { ACR, secondFactorDue } from '../oidc/mfa.js';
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
	): Promise<HeadlessSignedIn | HeadlessError> {
		const { realm, client } = site;
		if (client.grantTypes?.includes('authorization_code') !== true)
			return fail(reply, 400, 'unauthorized_client');
		const input = headlessSignInRequest.safeParse(body);
		if (!input.success || !mayAsk(client, input.data.scope))
			return fail(reply, 400, 'invalid_request');

		const { scope, code_challenge: codeChallenge, user_ip: ip } = input.data;
		// The User-Agent of the request is the one of the site's server, so it is not recorded.
		const result = await checkPassword(this.#deps, input.data, {
			realmId: realm.realmId,
			clientId: client.clientId,
			ip,
			headless: true,
		});
		if (!result.ok) return refusePassword(reply, result);
		if (
			realm.mfa !== undefined &&
			(await secondFactorDue(
				realm.mfa,
				result.userId,
				client.defaultAcrValues?.includes(ACR.mfa) === true,
			)) !== undefined
		) {
			return fail(reply, 403, 'insufficient_authorization');
		}
		const code = await issueAuthorizationCode(site, {
			accountId: result.userId,
			signedInAt: result.signedInAt,
			amr: ['pwd'],
			acr: ACR.singleFactor,
			scope,
			codeChallenge,
		});
		return { authorization_code: code };
	}
}
