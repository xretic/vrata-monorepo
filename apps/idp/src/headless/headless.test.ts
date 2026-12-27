// SPDX-License-Identifier: Apache-2.0
// The headless sign-in API (B1.29, ADR-0022) as mounted on the public listener.

import { Writable } from 'node:stream';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { headlessSignedIn } from '@vrata/contracts/headless';
import { hashPassword, randomToken } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import type { AdapterPayload } from 'oidc-provider';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPasswordAuthenticator } from '../authn/password.js';
import { BUSY } from '../authn/work-limiter.js';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import type { LimitEvent, LoginEvent } from '../interaction/services.js';
import { createProviderRegistry } from '../oidc/registry.js';
import {
	ACCOUNT,
	PUBLIC_AUTH_URL,
	REDIRECT_URI,
	publicClient,
	testRealmProvider,
} from '../oidc/test-support.js';
import { createAttemptLimits, type AttemptLimits } from '../security/attempt-limits.js';

// RFC 7636 appendix B example pair.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const PASSWORD = `${randomToken()}-correct`;

/** The same person has an account in both organizations, with a different password. */
const BETA_ACCOUNT = { ...ACCOUNT, id: '0d5c8a52-7f0e-4c39-8a55-6b1f2f1f7c11' };
const BETA_PASSWORD = `${randomToken()}-beta`;

const secrets = {
	shop: randomToken(),
	blog: randomToken(),
	hosted: randomToken(),
	machine: randomToken(),
	broken: randomToken(),
	narrow: randomToken(),
	strict: randomToken(),
	forum: randomToken(),
	console: randomToken(),
};
type Site = keyof typeof secrets;
const site = (clientId: Site, change: Record<string, unknown> = {}): AdapterPayload => ({
	...publicClient(clientId, false),
	token_endpoint_auth_method: 'client_secret_basic',
	client_secret: secrets[clientId],
	headless: true,
	...change,
});

let apps: IdpApps;
let app: NestFastifyApplication;
let limits: AttemptLimits = createAttemptLimits();
const logins: LoginEvent[] = [];
const refusals: LimitEvent[] = [];
/** Every password check: which organization it looked in. */
const checks: { realmId: string; email: string }[] = [];
/** ACCOUNT has an authenticator app. */
let hasFactor = false;
let mfaRequired = false;
let saturated = false;
let sessionsRevokedAt: Date | null = null;
/** How long ago the stored password was read when argon2 is done, in seconds. */
let checkTook = 0;

const unused = () => Promise.reject(new Error('not part of this API'));

beforeAll(async () => {
	const factor = () => Promise.resolve(hasFactor);
	const acme = await testRealmProvider(
		'acme',
		undefined,
		{
			get required() {
				return mfaRequired;
			},
			hasFactor: factor,
		},
		(sub) => (sub === ACCOUNT.id ? { ...ACCOUNT, sessionsRevokedAt } : undefined),
		{
			shop: site('shop'),
			blog: site('blog'),
			hosted: site('hosted', { headless: false }),
			narrow: site('narrow', {
				scope: 'openid email offline_access',
				grant_types: ['authorization_code'],
			}),
			strict: site('strict', { default_acr_values: ['vrata:loa:2'] }),
			machine: site('machine', {
				redirect_uris: [],
				response_types: [],
				grant_types: ['refresh_token'],
			}),
			broken: site('broken', { grant_types: ['nonsense'] }),
			// The database refuses such a row; the API must not depend on that alone.
			spa: { ...publicClient('spa', true), headless: true },
		},
	);
	const beta = await testRealmProvider(
		'beta',
		undefined,
		undefined,
		(sub) => (sub === BETA_ACCOUNT.id ? BETA_ACCOUNT : undefined),
		{ forum: site('forum') },
	);
	const system = await testRealmProvider('system', undefined, undefined, undefined, {
		console: site('console', { first_party: true }),
	});
	const providers = new Map([
		['acme', acme],
		['beta', beta],
		['system', system],
	]);
	const accounts = new Map([
		['acme-id', { userId: ACCOUNT.id, hash: await hashPassword(PASSWORD) }],
		['beta-id', { userId: BETA_ACCOUNT.id, hash: await hashPassword(BETA_PASSWORD) }],
		['system-id', { userId: ACCOUNT.id, hash: await hashPassword(PASSWORD) }],
	]);
	const passwords = await createPasswordAuthenticator({
		findLogin: (realmId, email) => {
			checks.push({ realmId, email });
			const account = email === ACCOUNT.email ? accounts.get(realmId) : undefined;
			return Promise.resolve(
				account && {
					...account,
					active: true,
					readAt: Math.floor(Date.now() / 1000) - checkTook,
				},
			);
		},
		currentHash: (realmId) => Promise.resolve(accounts.get(realmId)?.hash),
		rehash: () => Promise.resolve(),
	});
	apps = await createIdpApps(
		{ trustedProxyCidrs: [] },
		createLogger({
			service: 'idp-test',
			level: 'fatal',
			destination: new Writable({
				write: (_c, _e, done) => {
					done();
				},
			}),
		}),
		{ extensions: [] },
		{
			registry: createProviderRegistry({
				load: (realm) => Promise.resolve(providers.get(realm)),
			}),
			publicAuthUrl: PUBLIC_AUTH_URL,
			interaction: {
				passwords,
				passwordWork: {
					run: <T>(task: () => Promise<T>) =>
						saturated ? Promise.resolve(BUSY) : task(),
				},
				limits: {
					signIn: (attempt) => limits.signIn(attempt),
					allow: (action, attempt) => limits.allow(action, attempt),
				},
				login: (event) => {
					logins.push(event);
					return Promise.resolve();
				},
				limited: (event) => {
					refusals.push(event);
					return Promise.resolve();
				},
				registration: { register: unused },
				emailVerification: { verify: unused },
				passwordReset: { request: unused, complete: unused },
				totp: { attempt: unused, enroll: unused },
			},
		},
	);
	app = apps.publicApp;
}, 60_000);

afterAll(async () => {
	await apps.close();
});

beforeEach(() => {
	logins.length = 0;
	refusals.length = 0;
	checks.length = 0;
	limits = createAttemptLimits();
	hasFactor = false;
	mfaRequired = false;
	saturated = false;
	sessionsRevokedAt = null;
	checkTook = 0;
});

const basic = (clientId: string, secret: string) =>
	`Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`).toString('base64')}`;
const as = (clientId: Site) => ({ authorization: basic(clientId, secrets[clientId]) });

function signIn(
	headers: Record<string, string>,
	change: Record<string, unknown> = {},
	realm = 'acme',
) {
	return app.inject({
		method: 'POST',
		url: `/realms/${realm}/api/v1/sign-in`,
		headers: { 'content-type': 'application/json', ...headers },
		payload: JSON.stringify({
			email: ACCOUNT.email,
			password: PASSWORD,
			user_ip: '203.0.113.7',
			code_challenge: CHALLENGE,
			code_challenge_method: 'S256',
			...change,
		}),
	});
}

async function codeFor(clientId: Site, change?: Record<string, unknown>): Promise<string> {
	const response = await signIn(as(clientId), change);
	expect(response.statusCode).toBe(200);
	return response.json<{ authorization_code: string }>().authorization_code;
}

function redeem(clientId: Site, code: string, verifier: string | undefined, realm = 'acme') {
	return app.inject({
		method: 'POST',
		url: `/realms/${realm}/protocol/openid-connect/token`,
		headers: { 'content-type': 'application/x-www-form-urlencoded', ...as(clientId) },
		payload: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			...(verifier === undefined ? {} : { code_verifier: verifier }),
		}).toString(),
	});
}

const claimsOf = (idToken: string) =>
	JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString()) as Record<
		string,
		unknown
	>;

describe('SEC-API-01: the credentials of the site decide the organization', () => {
	it('signs in with the secret of the organization, in that organization only', async () => {
		const response = await signIn(as('shop'));
		expect(response.statusCode).toBe(200);
		expect(headlessSignedIn.parse(response.json()).authorization_code).not.toBe('');
		expect(response.headers['cache-control']).toBe('no-store');
		expect(response.headers['set-cookie']).toBeUndefined();
		expect(checks).toEqual([{ realmId: 'acme-id', email: ACCOUNT.email }]);
	});

	const wrong: [string, () => Record<string, string>, string?][] = [
		['no secret at all', () => ({})],
		['the secret of a site of another organization', () => as('forum')],
		['a site of this organization at another one', () => as('shop'), 'beta'],
		[
			'the name of a site here with the secret of a foreign one',
			() => ({
				authorization: basic('shop', secrets.forum),
			}),
		],
		['the secret of another site here', () => ({ authorization: basic('shop', secrets.blog) })],
		['an unknown site', () => ({ authorization: basic('nobody', randomToken()) })],
		['a wrong secret', () => ({ authorization: basic('shop', randomToken()) })],
		['an empty secret', () => ({ authorization: basic('shop', '') })],
		['a site without the headless flag', () => as('hosted')],
		['a site whose settings do not load', () => as('broken')],
		['a public client', () => ({ authorization: basic('spa', '') })],
		['a public client with a made-up secret', () => ({ authorization: basic('spa', 'x') })],
		['an unknown organization', () => as('shop'), 'nowhere'],
		['a name that is no organization', () => as('shop'), 'ACME'],
		['a NUL in the name', () => ({ authorization: basic('shop\u0000', secrets.shop) })],
		[
			'a NUL after the secret',
			() => ({
				authorization: basic('shop', `${secrets.shop}\u0000`),
			}),
		],
		['a bearer token', () => ({ authorization: `Bearer ${secrets.shop}` })],
		['something that is not base64', () => ({ authorization: 'Basic %%%' })],
		['no colon', () => ({ authorization: `Basic ${Buffer.from('shop').toString('base64')}` })],
		[
			'a broken escape',
			() => ({
				authorization: `Basic ${Buffer.from('shop:%zz').toString('base64')}`,
			}),
		],
	];

	it.each(wrong)('refuses %s, all with one answer', async (_name, headers, realm) => {
		const reference = await signIn({ authorization: basic('shop', 'wrong') });
		const response = await signIn(headers(), {}, realm);
		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: 'invalid_client' });
		expect(response.body).toBe(reference.body);
		const comparable = (headers: object) => ({ ...headers, date: undefined });
		expect(comparable(response.headers)).toEqual(comparable(reference.headers));
		// Before any other work: no password was looked at.
		expect(checks).toEqual([]);
		expect(logins).toEqual([]);
	});

	it.each(['realm', 'realm_id', 'organization_id', 'client_id'])(
		'an organization named in the body as %s is refused, not followed',
		async (name) => {
			const response = await signIn(as('forum'), { [name]: 'acme' }, 'beta');
			expect(response.statusCode).toBe(400);
			expect(response.json()).toEqual({ error: 'invalid_request' });
			expect(checks).toEqual([]);
		},
	);

	it('an account of one organization does not open the other', async () => {
		const response = await signIn(as('forum'), { password: PASSWORD }, 'beta');
		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: 'invalid_credentials' });
		expect((await signIn(as('forum'), { password: BETA_PASSWORD }, 'beta')).statusCode).toBe(
			200,
		);
	});

	it('a code of one organization is worthless at another', async () => {
		const code = await codeFor('shop');
		const response = await redeem('forum', code, VERIFIER, 'beta');
		expect(response.statusCode).toBe(400);
		expect(response.json()).toMatchObject({ error: 'invalid_grant' });
	});
});

describe('SEC-API-02: who may never use the API', () => {
	it('refuses the system realm, even to a client whose flag is on', async () => {
		const response = await signIn(as('console'), {}, 'system');
		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: 'invalid_client' });
		expect(checks).toEqual([]);
	});

	it('refuses a client that is not registered for sign-ins', async () => {
		const response = await signIn(as('machine'));
		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: 'unauthorized_client' });
		expect(checks).toEqual([]);
	});

	it('refuses a scope that the client is not registered for', async () => {
		// The client has no refresh_token grant, so offline_access would promise what it cannot get.
		for (const scope of ['openid profile', 'openid offline_access'])
			expect((await signIn(as('narrow'), { scope })).json()).toEqual({
				error: 'invalid_request',
			});
		expect((await signIn(as('narrow'), { scope: 'openid email' })).statusCode).toBe(200);
	});
});

describe('SEC-API-03: a code, never tokens', () => {
	it('the token endpoint turns the code into tokens of this organization, once', async () => {
		const code = await codeFor('shop', { scope: 'openid email offline_access' });
		const response = await redeem('shop', code, VERIFIER);
		expect(response.statusCode).toBe(200);
		const tokens = response.json<{ id_token: string; refresh_token: string; scope: string }>();
		expect(tokens.refresh_token).toEqual(expect.any(String));
		expect(tokens.scope).toBe('openid email offline_access');
		expect(claimsOf(tokens.id_token)).toMatchObject({
			iss: `${PUBLIC_AUTH_URL}/realms/acme`,
			aud: 'shop',
			sub: ACCOUNT.id,
			acr: 'vrata:loa:1',
			amr: ['pwd'],
		});
		expect((await redeem('shop', code, VERIFIER)).statusCode).toBe(400);
		// SEC-PROT-04: using a code twice also ends what the first use gave.
		const refreshed = await app.inject({
			method: 'POST',
			url: '/realms/acme/protocol/openid-connect/token',
			headers: { 'content-type': 'application/x-www-form-urlencoded', ...as('shop') },
			payload: new URLSearchParams({
				grant_type: 'refresh_token',
				refresh_token: tokens.refresh_token,
			}).toString(),
		});
		expect(refreshed.statusCode).toBe(400);
	});

	it.each([
		['another site of the organization', 'blog', VERIFIER],
		['a wrong verifier', 'shop', randomToken()],
		['no verifier', 'shop', undefined],
	] as const)('the code does not work for %s', async (_name, clientId, verifier) => {
		const response = await redeem(clientId, await codeFor('shop'), verifier);
		expect(response.statusCode).toBe(400);
		expect(response.json()).toMatchObject({ error: 'invalid_grant' });
	});

	it.each([
		['no challenge', { code_challenge: undefined }],
		['the plain method', { code_challenge_method: 'plain' }],
	])('gives no code with %s', async (_name, change) => {
		const response = await signIn(as('shop'), change);
		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: 'invalid_request' });
	});

	it('SEC-AUTH-07: a password checked while the user was signed out everywhere is refused', async () => {
		checkTook = 10;
		sessionsRevokedAt = new Date(Date.now() - 5_000);
		expect((await redeem('shop', await codeFor('shop'), VERIFIER)).json()).toMatchObject({
			error: 'invalid_grant',
		});
	});

	it('SEC-AUTH-07: a code from before "sign out everywhere" is refused', async () => {
		const code = await codeFor('shop');
		sessionsRevokedAt = new Date();
		expect((await redeem('shop', code, VERIFIER)).json()).toMatchObject({
			error: 'invalid_grant',
		});
	});
});

describe('no code before the second factor', () => {
	it.each([
		['the user has an authenticator app', () => (hasFactor = true)],
		['the organization requires one', () => (mfaRequired = true)],
	])('SEC-AUTH-08: answers insufficient_authorization when %s', async (_name, setUp) => {
		setUp();
		const response = await signIn(as('shop'));
		expect(response.statusCode).toBe(403);
		expect(response.json()).toEqual({ error: 'insufficient_authorization' });
	});

	it('SEC-AUTH-08: answers the same when the client always asks for one', async () => {
		expect((await signIn(as('strict'))).json()).toEqual({
			error: 'insufficient_authorization',
		});
	});

	it('SEC-AUTH-03: says so only after the right password', async () => {
		hasFactor = true;
		const response = await signIn(as('shop'), { password: 'wrong-password-1' });
		expect(response.json()).toEqual({ error: 'invalid_credentials' });
	});
});

describe('SEC-AUTH-03: the site learns no more than the login page', () => {
	it('an unknown e-mail and a wrong password get the same answer', async () => {
		const unknown = await signIn(as('shop'), { email: 'nobody@example.test' });
		const wrong = await signIn(as('shop'), { password: 'wrong-password-1' });
		expect(unknown.statusCode).toBe(401);
		expect([wrong.statusCode, wrong.body]).toEqual([unknown.statusCode, unknown.body]);
		expect(unknown.json()).toEqual({ error: 'invalid_credentials' });
	});

	it('SEC-DATA-05: records the site, the address it named and how, never the e-mail', async () => {
		await signIn(
			{ ...as('shop'), 'user-agent': 'site-backend/1' },
			{ email: 'x@example.test' },
		);
		await signIn(as('shop'));
		const same = { realmId: 'acme-id', clientId: 'shop', ip: '203.0.113.7', headless: true };
		expect(logins).toEqual([
			{ ...same, outcome: 'failure', reason: 'unknown_account' },
			{ ...same, outcome: 'success', userId: ACCOUNT.id },
		]);
	});
});

describe('SEC-API-05: limits per site', () => {
	const failures = async (clientId: Site, count: number) => {
		for (let index = 0; index < count; index += 1)
			await signIn(as(clientId), { password: 'wrong-password-1' });
	};

	it('false addresses of one site do not stop another, nor the login page', async () => {
		await failures('shop', 5);
		const refused = await signIn(as('shop'));
		expect(refused.statusCode).toBe(429);
		expect(refused.json()).toEqual({ error: 'rate_limited' });
		expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
		expect(refusals).toEqual([
			{
				realmId: 'acme-id',
				limit: 'sign_in',
				clientId: 'shop',
				ip: '203.0.113.7',
				headless: true,
			},
		]);
		expect((await signIn(as('blog'))).statusCode).toBe(200);
		const page = { realmId: 'acme-id', subject: ACCOUNT.email, address: '203.0.113.7' };
		expect((await limits.signIn(page)).allowed).toBe(true);
	});

	it('SEC-AUTH-05: turns password work away while the instance is saturated', async () => {
		saturated = true;
		const response = await signIn(as('shop'));
		expect(response.statusCode).toBe(503);
		expect(response.headers['retry-after']).toBe('1');
	});
});

describe('SEC-API-07: not for browsers', () => {
	it.each(['https://shop.example.test', PUBLIC_AUTH_URL, 'null'])(
		'refuses a request with Origin %s, also with the right secret',
		async (origin) => {
			const response = await signIn({ ...as('shop'), origin });
			expect(response.statusCode).toBe(403);
			expect(response.headers).not.toHaveProperty('access-control-allow-origin');
			expect(checks).toEqual([]);
		},
	);

	it('answers no preflight', async () => {
		const response = await app.inject({
			method: 'OPTIONS',
			url: '/realms/acme/api/v1/sign-in',
			headers: {
				origin: REDIRECT_URI,
				'access-control-request-method': 'POST',
				'access-control-request-headers': 'authorization',
			},
		});
		expect(response.statusCode).toBe(404);
		expect(
			Object.keys(response.headers).filter((name) => name.startsWith('access-control')),
		).toEqual([]);
	});

	it('takes JSON only', async () => {
		const response = await signIn({ ...as('shop'), 'content-type': 'text/plain' });
		expect(response.statusCode).toBe(415);
	});
});
