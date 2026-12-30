// SPDX-License-Identifier: Apache-2.0
// Stand-in for the headless API of apps/idp (ADR-0023), for the one client of the demo app.
import type { IncomingMessage } from 'node:http';
import {
	headlessPasswordResetComplete,
	headlessPasswordResetRequest,
	headlessRegisterRequest,
	headlessSignInRequest,
	headlessTotpRequest,
	headlessVerifyEmailRequest,
} from '@vrata/contracts/headless';
import { base64url } from 'jose';
import type Provider from 'oidc-provider';
import type { z } from 'zod';
import { accountAction, refuse, type Refusal, type Step } from './accounts.ts';
import { checkCode, findPerson, type Person } from './directory.ts';
import { readJson } from './http.ts';
import { readGenerated, type Realm } from './settings.ts';

const CLIENT = 'demo-rp';
const credentials = Buffer.from(`${CLIENT}:${readGenerated().demoClientSecret}`).toString('base64');

const ACCOUNT_BODIES = new Map<string, z.ZodType<{ user_ip: string }>>([
	['register', headlessRegisterRequest],
	['verify-email', headlessVerifyEmailRequest],
	['password-reset/request', headlessPasswordResetRequest],
	['password-reset/complete', headlessPasswordResetComplete],
]);

interface Pending {
	readonly person: Person;
	readonly scope: string;
	readonly codeChallenge: string;
}
/** Sign-ins that wait for the second factor. */
const waiting = new Map<string, Pending>();

async function issueCode(
	provider: Provider,
	{ person, scope, codeChallenge }: Pending,
	mfa: boolean,
) {
	const client = await provider.Client.find(CLIENT);
	if (client === undefined) throw new Error('the demo client is missing');
	const grant = new provider.Grant({ clientId: CLIENT, accountId: person.id });
	grant.addOIDCScope(scope);
	const code = new provider.AuthorizationCode({
		client,
		accountId: person.id,
		scope,
		grantId: await grant.save(),
		gty: 'authorization_code',
		acr: mfa ? 'vrata:loa:2' : 'vrata:loa:1',
		amr: mfa ? ['pwd', 'otp'] : ['pwd'],
		authTime: Math.floor(Date.now() / 1_000),
		codeChallenge,
		codeChallengeMethod: 'S256',
	});
	return { authorization_code: await code.save() };
}

export async function headlessStep(
	provider: Provider,
	realm: Realm,
	action: string,
	request: IncomingMessage,
): Promise<Step | Refusal | object> {
	if (request.headers.origin !== undefined) return { status: 403, error: 'forbidden' };
	if (realm !== 'default' || request.headers.authorization !== `Basic ${credentials}`) {
		return refuse(401, 'invalid_client');
	}
	const body = await readJson(request);
	if (action === 'sign-in') {
		const input = headlessSignInRequest.safeParse(body);
		if (!input.success) return refuse(400, 'invalid_request');
		const { email, password, scope, code_challenge: codeChallenge } = input.data;
		const person = findPerson(realm, email);
		if (person?.password !== password || !person.verified || person.disabled) {
			return refuse(401, 'invalid_credentials');
		}
		person.lastLoginAt = new Date().toISOString();
		if (person.totp === undefined) {
			return issueCode(provider, { person, scope, codeChallenge }, false);
		}
		const session = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
		waiting.set(session, { person, scope, codeChallenge });
		return {
			status: 403,
			error: 'insufficient_authorization',
			auth_session: session,
			second_factor: 'verify',
		};
	}
	if (action === 'sign-in/totp') {
		const input = headlessTotpRequest.safeParse(body);
		if (!input.success) return refuse(400, 'invalid_request');
		const pending = waiting.get(input.data.auth_session);
		if (pending?.person.totp === undefined) return refuse(400, 'invalid_session');
		if (!checkCode(pending.person.totp, input.data.code)) {
			return refuse(401, 'invalid_credentials');
		}
		waiting.delete(input.data.auth_session);
		return issueCode(provider, pending, true);
	}
	const input = ACCOUNT_BODIES.get(action)?.safeParse(body);
	if (input === undefined) return refuse(404, 'not_found');
	if (!input.success) return refuse(400, 'invalid_request');
	const { user_ip: address, ...rest } = input.data;
	// The gateway adds the address of the browser, which runs on this machine.
	if (!['127.0.0.1', '::1'].includes(address)) throw new Error('user_ip is not the browser');
	return accountAction(realm, action, rest, true);
}
