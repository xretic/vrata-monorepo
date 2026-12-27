// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	headlessPasswordResetComplete,
	headlessPasswordResetRequest,
	headlessRegisterRequest,
	headlessSignInRequest,
	headlessTotpRequest,
	headlessVerifyEmailRequest,
} from './headless.js';

const valid = {
	email: 'ada@example.test',
	password: 'typed by the user',
	user_ip: '203.0.113.7',
	code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
	code_challenge_method: 'S256',
};
const accepts = (change: Record<string, unknown>) =>
	headlessSignInRequest.safeParse({ ...valid, ...change }).success;

describe('SEC-API-01, SEC-API-06: accounts', () => {
	const user_ip = '203.0.113.7';
	const email = 'ada@example.test';
	const password = 'typed by the user';
	it.each([
		['register', headlessRegisterRequest, { email, password }],
		['verify-email', headlessVerifyEmailRequest, { token: 't', password }],
		['password-reset/request', headlessPasswordResetRequest, { email }],
		['password-reset/complete', headlessPasswordResetComplete, { token: 't', password }],
	] as const)(
		'%s takes neither an organization nor an address for links',
		(_name, schema, body) => {
			expect(schema.safeParse({ ...body, user_ip }).success).toBe(true);
			expect(schema.safeParse(body).success).toBe(false);
			for (const extra of [
				'realm',
				'realm_id',
				'organization_id',
				'client_id',
				'verify_email_uri',
				'redirect_uri',
			])
				expect(schema.safeParse({ ...body, user_ip, [extra]: 'x' }).success, extra).toBe(
					false,
				);
		},
	);
});

describe('headlessTotpRequest', () => {
	const step = {
		auth_session: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
		code: '123 456',
		user_ip: '203.0.113.7',
	};

	it('takes the code as apps show it', () => {
		expect(headlessTotpRequest.parse(step).code).toBe('123456');
	});

	it.each([
		['no session', { auth_session: undefined }],
		['a session that is none', { auth_session: 'x\u0000' }],
		['no address', { user_ip: undefined }],
		['a realm', { realm: 'beta' }],
		['another account', { user_id: '1' }],
	])('SEC-API-04: refuses %s', (_name, change) => {
		expect(headlessTotpRequest.safeParse({ ...step, ...change }).success).toBe(false);
	});
});

describe('headlessSignInRequest', () => {
	it('asks for openid unless the site names scopes', () => {
		expect(headlessSignInRequest.parse(valid).scope).toBe('openid');
		expect(accepts({ scope: 'openid offline_access profile email' })).toBe(true);
	});

	it.each([
		['an unknown scope', { scope: 'openid admin' }],
		['scopes without openid', { scope: 'email' }],
		['an empty scope', { scope: '' }],
	])('refuses %s', (_name, change) => {
		expect(accepts(change)).toBe(false);
	});

	it.each(['realm', 'realm_id', 'organization', 'organization_id', 'client_id'])(
		'SEC-API-01: refuses %s in the body',
		(name) => {
			expect(accepts({ [name]: 'beta' })).toBe(false);
		},
	);

	it.each([
		['no challenge', { code_challenge: undefined }],
		['a short challenge', { code_challenge: 'abc' }],
		['a challenge with other characters', { code_challenge: `${'a'.repeat(42)}=` }],
		['no method', { code_challenge_method: undefined }],
		['the plain method', { code_challenge_method: 'plain' }],
	])('SEC-API-03: refuses %s', (_name, change) => {
		expect(accepts(change)).toBe(false);
	});

	it('SEC-API-05: needs one valid address of the user', () => {
		expect(accepts({ user_ip: '2001:db8::1' })).toBe(true);
		for (const user_ip of [undefined, '', 'unknown', '203.0.113.7, 10.0.0.1', '203.0.113.0/24'])
			expect(accepts({ user_ip }), String(user_ip)).toBe(false);
	});
});
