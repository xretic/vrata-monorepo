// SPDX-License-Identifier: Apache-2.0
// The headless sign-in API (B1.29, ADR-0022) as mounted on the public listener.

import { Writable } from 'node:stream';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { headlessSecondFactor, headlessSignedIn } from '@vrata/contracts/headless';
import { base32Encode, generateTotpSecret, hashPassword, randomToken } from '@vrata/crypto';
import type { RequestContext } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import type { AdapterPayload } from 'oidc-provider';
import { createBlocklist } from '@vrata/domain';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { createPasswordReset } from '../registration/password-reset.js';
import { createRegistration } from '../registration/registration.js';
import { createEmailVerification } from '../registration/verify-email.js';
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

/** What the authenticator service was asked, and what it says to any code but `CODE`. */
interface FactorCall {
	readonly realmId: string;
	readonly userId: string;
	readonly signedInAt: number;
	readonly request?: RequestContext;
}
const attempts: FactorCall[] = [];
const enrolments: FactorCall[] = [];
/** Lets a test hold the answers until several requests are past the look at the session. */
let beforeAttempt: () => Promise<void> = () => Promise.resolve();
const CODE = '123456';
let refusal: 'invalid_code' | 'rate_limited' | 'not_enrolled' | 'revoked' = 'invalid_code';
let mayEnroll = true;

/** What reached the storage of accounts: which organization, for whom, through which site. */
const stored: Record<string, unknown>[] = [];
const VERIFY_TOKEN = randomToken();
const RESET_TOKEN = randomToken();
const NEW_PASSWORD = `${randomToken()}-new`;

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
					signIn: (...args) => limits.signIn(...args),
					allow: (...args) => limits.allow(...args),
				},
				login: (event) => {
					logins.push(event);
					return Promise.resolve();
				},
				challenges: {
					create: () => {
						throw new Error('a site cannot be asked for a proof of work');
					},
					accept: () => Promise.resolve(false),
				},
				limited: (event) => {
					refusals.push(event);
					return Promise.resolve();
				},
				registration: createRegistration({
					blocklist: createBlocklist([]),
					register: ({ passwordHash, ...input }) => {
						stored.push({ ...input, hashed: passwordHash.startsWith('$argon2id$') });
						return Promise.resolve();
					},
				}),
				emailVerification: await createEmailVerification({
					verify: async (realmId, token, checkPassword, request) => {
						stored.push({ realmId, ...request });
						if (realmId !== 'acme-id' || token !== VERIFY_TOKEN)
							return { ok: false, reason: 'invalid_token' };
						return (await checkPassword(accounts.get(realmId)?.hash))
							? { ok: true, userId: ACCOUNT.id }
							: { ok: false, reason: 'wrong_password' };
					},
				}),
				passwordReset: createPasswordReset({
					blocklist: createBlocklist([]),
					pause: () => Promise.resolve(),
					request: (realmId, email, request) => {
						stored.push({ realmId, email, ...request });
						return Promise.resolve();
					},
					complete: async (realmId, token, choose, request) => {
						stored.push({ realmId, ...request });
						if (realmId !== 'acme-id' || token !== RESET_TOKEN)
							return { ok: false, reason: 'invalid_token' };
						const chosen = await choose(accounts.get(realmId)?.hash);
						return chosen.ok ? { ok: true, userId: ACCOUNT.id } : chosen;
					},
				}),
				totp: {
					attempt: async (realmId, userId, code, signedInAt, request) => {
						attempts.push({ realmId, userId, signedInAt, request });
						await beforeAttempt();
						if (code === CODE) return { ok: true, enrolled: false };
						return refusal === 'rate_limited'
							? { ok: false, reason: refusal, retryAfterSeconds: 840 }
							: { ok: false, reason: refusal };
					},
					enroll: (realmId, _slug, userId, signedInAt) => {
						enrolments.push({ realmId, userId, signedInAt });
						const secret = base32Encode(generateTotpSecret());
						return Promise.resolve(
							mayEnroll
								? { ok: true, secret, uri: `otpauth://totp/x?secret=${secret}` }
								: { ok: false },
						);
					},
				},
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
	attempts.length = 0;
	stored.length = 0;
	enrolments.length = 0;
	refusal = 'invalid_code';
	mayEnroll = true;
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
		const answer = headlessSecondFactor.parse(response.json());
		expect(answer.second_factor).toBe(hasFactor ? 'verify' : 'enroll');
		expect(answer.auth_session).toMatch(/^[\w-]{43}$/);
	});

	it('SEC-AUTH-08: answers the same when the client always asks for one', async () => {
		expect((await signIn(as('strict'))).json()).toMatchObject({
			error: 'insufficient_authorization',
			second_factor: 'enroll',
		});
	});

	it('SEC-AUTH-03: says so only after the right password', async () => {
		hasFactor = true;
		const response = await signIn(as('shop'), { password: 'wrong-password-1' });
		expect(response.json()).toEqual({ error: 'invalid_credentials' });
	});
});

describe('SEC-API-04: the second step', () => {
	afterEach(() => {
		vi.useRealTimers();
		beforeAttempt = () => Promise.resolve();
	});

	const second = (
		clientId: Site,
		session: string,
		change: Record<string, unknown> = {},
		{ step = 'totp', realm = 'acme' } = {},
	) =>
		app.inject({
			method: 'POST',
			url: `/realms/${realm}/api/v1/sign-in/${step}`,
			headers: { 'content-type': 'application/json', ...as(clientId) },
			payload: JSON.stringify({
				auth_session: session,
				user_ip: '203.0.113.7',
				...(step === 'totp' ? { code: CODE } : {}),
				...change,
			}),
		});
	const enroll = (clientId: Site, session: string) =>
		second(clientId, session, {}, { step: 'totp/enroll' });
	/** The right password of a user who has an authenticator app, unless told otherwise. */
	async function sessionFor(clientId: Site, factor = true): Promise<string> {
		hasFactor = factor;
		mfaRequired = !factor;
		return headlessSecondFactor.parse((await signIn(as(clientId))).json()).auth_session;
	}
	const refused = { error: 'invalid_session' };

	it('a valid code gives a code for the same user and challenge, with both factors', async () => {
		const response = await second('shop', await sessionFor('shop'));
		expect(response.statusCode).toBe(200);
		const { authorization_code: code } = headlessSignedIn.parse(response.json());
		const tokens = await redeem('shop', code, VERIFIER);
		expect(claimsOf(tokens.json<{ id_token: string }>().id_token)).toMatchObject({
			sub: ACCOUNT.id,
			aud: 'shop',
			acr: 'vrata:loa:2',
			amr: ['pwd', 'otp'],
		});
		// SEC-API-05: the audit event says who named the address.
		expect(attempts).toEqual([
			{
				realmId: 'acme-id',
				userId: ACCOUNT.id,
				signedInAt: expect.any(Number) as number,
				request: { ip: '203.0.113.7', headlessClientId: 'shop' },
			},
		]);
	});

	it('SEC-AUTH-07: counts from the password, not from the code', async () => {
		checkTook = 10;
		const before = Math.floor(Date.now() / 1000);
		await second('shop', await sessionFor('shop'));
		expect(attempts[0]?.signedInAt).toBeLessThanOrEqual(before - 9);
	});

	it('works for the site that began it only', async () => {
		const session = await sessionFor('shop');
		for (const response of [
			await second('blog', session),
			await second('forum', session, {}, { realm: 'beta' }),
		]) {
			expect(response.statusCode).toBe(400);
			expect(response.json()).toEqual(refused);
		}
		expect(attempts).toEqual([]);
		expect((await second('forum', session)).json()).toEqual({ error: 'invalid_client' });
		expect((await second('shop', session)).statusCode).toBe(200);
	});

	it('works once, also for two requests at the same moment', async () => {
		const session = await sessionFor('shop');
		beforeAttempt = () => vi.waitUntil(() => attempts.length === 2).then(() => undefined);
		const both = await Promise.all([second('shop', session), second('shop', session)]);
		expect(both.map((response) => response.statusCode).sort()).toEqual([200, 400]);
		// A used one does not even reach the codes.
		expect((await second('shop', session)).json()).toEqual(refused);
		expect(attempts).toHaveLength(2);
	});

	it('ends after ten minutes', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const session = await sessionFor('shop');
		vi.setSystemTime(Date.now() + 599_000);
		refusal = 'invalid_code';
		expect((await second('shop', session, { code: '000000' })).statusCode).toBe(401);
		vi.setSystemTime(Date.now() + 2_000);
		expect((await second('shop', session)).json()).toEqual(refused);
	});

	it('a wrong code gives nothing and may be corrected', async () => {
		const session = await sessionFor('shop');
		const wrong = await second('shop', session, { code: '000000' });
		expect(wrong.statusCode).toBe(401);
		expect(wrong.json()).toEqual({ error: 'invalid_credentials' });
		expect((await second('shop', session)).statusCode).toBe(200);
	});

	it.each([
		['revoked', 400, 'invalid_session'],
		['not_enrolled', 400, 'invalid_session'],
		['rate_limited', 429, 'rate_limited'],
	] as const)('no code when the factor is %s', async (reason, status, error) => {
		const session = await sessionFor('shop');
		refusal = reason;
		const response = await second('shop', session, { code: '000000' });
		expect(response.statusCode).toBe(status);
		expect(response.json()).toEqual({ error });
		expect(response.headers['retry-after']).toBe(status === 429 ? '840' : undefined);
	});

	it('an authorization code or a made-up value is no session', async () => {
		for (const session of [await codeFor('shop'), randomToken()])
			expect((await second('shop', session)).json()).toEqual(refused);
		expect(attempts).toEqual([]);
	});

	it('sets up an app only for a user who has none', async () => {
		const response = await enroll('shop', await sessionFor('shop', false));
		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual({
			secret: expect.stringMatching(/^[A-Z2-7]{32}$/) as string,
			uri: expect.stringContaining('otpauth://totp/') as string,
		});
		expect(response.headers['cache-control']).toBe('no-store');
		expect(enrolments).toHaveLength(1);
		// The password alone never replaces a factor.
		expect((await enroll('shop', await sessionFor('shop'))).json()).toEqual(refused);
		expect((await enroll('blog', await sessionFor('shop', false))).json()).toEqual(refused);
		expect(enrolments).toHaveLength(1);
		mayEnroll = false;
		expect((await enroll('shop', await sessionFor('shop', false))).json()).toEqual(refused);
	});

	it('SEC-API-05: counts against the limit of the site', async () => {
		const seen: unknown[] = [];
		const session = await sessionFor('shop');
		limits = {
			...limits,
			allow: (action, attempt) => {
				seen.push([action, attempt]);
				return Promise.resolve({
					allowed: false,
					reason: 'limit' as const,
					retryAfterSeconds: 7,
					report: true,
				});
			},
		};
		for (const response of [await second('shop', session), await enroll('shop', session)]) {
			expect(response.statusCode).toBe(429);
			expect(response.headers['retry-after']).toBe('7');
		}
		const attempt = {
			realmId: 'acme-id',
			subject: session,
			address: '203.0.113.7',
			site: 'shop',
		};
		expect(seen).toEqual([
			['totp', attempt],
			['totp', attempt],
		]);
		expect(refusals[0]).toMatchObject({ limit: 'totp', clientId: 'shop', headless: true });
		expect(attempts).toEqual([]);
	});
});

describe('accounts (B1.31)', () => {
	const email = 'new@example.test';
	const BODIES = {
		register: { email, password: NEW_PASSWORD },
		'verify-email': { token: VERIFY_TOKEN, password: PASSWORD },
		'password-reset/request': { email },
		'password-reset/complete': { token: RESET_TOKEN, password: NEW_PASSWORD },
	};
	type Step = keyof typeof BODIES;
	const STEPS = Object.keys(BODIES) as Step[];
	const call = (
		step: Step,
		change: Record<string, unknown> = {},
		headers: Record<string, string> = as('shop'),
		realm = 'acme',
	) =>
		app.inject({
			method: 'POST',
			url: `/realms/${realm}/api/v1/${step}`,
			headers: { 'content-type': 'application/json', ...headers },
			payload: JSON.stringify({ ...BODIES[step], user_ip: '203.0.113.7', ...change }),
		});
	const from = { realmId: 'acme-id', ip: '203.0.113.7', headlessClientId: 'shop' };

	it.each([
		['register', { result: 'check_inbox' }, { email, hashed: true }],
		['verify-email', { result: 'email_verified' }, {}],
		['password-reset/request', { result: 'check_inbox' }, { email }],
		['password-reset/complete', { result: 'password_changed' }, {}],
	] as const)(
		'SEC-API-01: %s works in the organization of the site',
		async (step, answer, more) => {
			const response = await call(
				step,
				{},
				{ ...as('shop'), 'user-agent': 'site-backend/1' },
			);
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual(answer);
			expect(response.headers['set-cookie']).toBeUndefined();
			expect(stored).toEqual([{ ...from, ...more }]);
		},
	);

	it.each(STEPS)(
		'SEC-API-01: %s refuses a foreign site and an organization in the body',
		async (step) => {
			for (const [headers, realm] of [
				[as('forum'), 'acme'],
				[as('shop'), 'beta'],
				[as('hosted'), 'acme'],
				[as('console'), 'system'],
				[{}, 'acme'],
			] as const) {
				const response = await call(step, {}, headers, realm);
				expect(response.statusCode).toBe(401);
				expect(response.json()).toEqual({ error: 'invalid_client' });
			}
			const named = await call(step, { realm: 'beta' });
			expect(named.json()).toEqual({ error: 'invalid_request' });
			const browser = await call(step, {}, { ...as('shop'), origin: PUBLIC_AUTH_URL });
			expect(browser.statusCode).toBe(403);
			expect(stored).toEqual([]);
		},
	);

	it('SEC-API-01: a link of one organization is worthless at another', async () => {
		for (const step of ['verify-email', 'password-reset/complete'] as const) {
			const response = await call(step, {}, as('forum'), 'beta');
			expect(response.statusCode).toBe(400);
			expect(response.json()).toEqual({ error: 'invalid_token' });
		}
	});

	it('nobody registers where registration is closed', async () => {
		const response = await call('register', {}, as('forum'), 'beta');
		expect(response.statusCode).toBe(404);
		expect(response.json()).toEqual({ error: 'not_found' });
		expect(stored).toEqual([]);
	});

	it('SEC-AUTH-02: a weak password is refused before anything is stored or redeemed', async () => {
		for (const step of ['register', 'password-reset/complete'] as const) {
			const response = await call(step, { password: 'short' });
			expect(response.statusCode).toBe(400);
			expect(response.json()).toEqual({ error: 'weak_password', reason: 'too_short' });
		}
		expect(stored).toEqual([]);
		expect((await call('password-reset/complete', { password: PASSWORD })).json()).toEqual({
			error: 'weak_password',
			reason: 'same_as_previous',
		});
	});

	it('SEC-AUTH-12: the link alone does not confirm an address', async () => {
		const response = await call('verify-email', { password: NEW_PASSWORD });
		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: 'invalid_credentials' });
	});

	it.each([
		['register', 'register', email],
		['verify-email', 'link', VERIFY_TOKEN],
		['password-reset/request', 'reset', email],
		['password-reset/complete', 'link', RESET_TOKEN],
	] as const)(
		'SEC-API-05: %s asks the limits first, for this site',
		async (step, action, subject) => {
			const seen: unknown[] = [];
			limits = {
				...limits,
				allow: (...asked) => {
					seen.push(asked);
					return Promise.resolve({
						allowed: false,
						reason: 'limit' as const,
						retryAfterSeconds: 9,
						report: true,
					});
				},
			};
			const response = await call(step);
			expect(response.statusCode).toBe(429);
			expect(response.json()).toEqual({ error: 'rate_limited' });
			expect(response.headers['retry-after']).toBe('9');
			const attempt = { realmId: 'acme-id', subject, address: '203.0.113.7', site: 'shop' };
			expect(seen).toEqual([[action, attempt]]);
			expect(refusals).toMatchObject([{ limit: action, clientId: 'shop', headless: true }]);
			expect(stored).toEqual([]);
		},
	);

	it.each(['register', 'verify-email', 'password-reset/complete'] as const)(
		'SEC-AUTH-05: %s is turned away while the instance is saturated',
		async (step) => {
			saturated = true;
			const response = await call(step);
			expect(response.statusCode).toBe(503);
			expect(response.headers['retry-after']).toBe('1');
			expect(stored).toEqual([]);
		},
	);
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
