// SPDX-License-Identifier: Apache-2.0
// B1.11 acceptance: the interaction API as mounted on both listeners.

import { Writable } from 'node:stream';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hashPassword, randomToken, sha256, totpCode, totpStep, verifyTotp } from '@vrata/crypto';
import { challengeRequired, interactionDetails } from '@vrata/contracts/interaction';
import { createLogger } from '@vrata/logger';
import { errors } from 'oidc-provider';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	afterMfaFailure,
	createBlocklist,
	mfaAttemptAllowed,
	type MfaFailureState,
} from '@vrata/domain';
import { createTotpService } from '../authn/totp.js';
import { BUSY } from '@vrata/passwords';
import { createPasswordAuthenticator } from '../authn/password.js';
import { createPasswordReset } from '../registration/password-reset.js';
import { createRegistration } from '../registration/registration.js';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import {
	createProviderRegistry,
	type ProviderRegistry,
	type RealmProvider,
} from '../oidc/registry.js';
import {
	ACCOUNT,
	FORM_SECRETS,
	PUBLIC_AUTH_URL,
	REDIRECT_URI,
	testRealmProvider,
} from '../oidc/test-support.js';
import { createEmailVerification } from '../registration/verify-email.js';
import { createAttemptLimits, type AttemptLimits } from '../security/attempt-limits.js';
import { createChallenges } from '../security/challenge.js';
import type { LimitEvent, LoginEvent } from './services.js';

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const PASSWORD = `${randomToken()}-correct`;
const AUTH = '/realms/acme/protocol/openid-connect/auth';

let apps: IdpApps;
let app: NestFastifyApplication;
let internal: NestFastifyApplication;
const events: LoginEvent[] = [];
const registered: { email: string; passwordHash: string }[] = [];
const VERIFY_TOKEN = randomToken();
const RESET_TOKEN = randomToken();
const resetRequests: string[] = [];
let storedHash = '';
/** users.sessions_revoked_at of ACCOUNT in the acme realm. */
let sessionsRevokedAt: Date | null = null;
/** When set, the password-work limiter is full (A15). */
let saturated = false;
/** Every test starts with fresh counters. */
let limits: AttemptLimits = createAttemptLimits();
const limitEvents: LimitEvent[] = [];
/** Where the calls of the login app came from, as the storage gets it. */
const origins: unknown[] = [];

/** In-memory stand-in for the TOTP repository (the real one is tested in @vrata/db). */
interface Factor {
	secret: Uint8Array;
	lastUsedStep?: number;
	confirmed: boolean;
}
const factors = new Map<string, Factor>();
const mfaFailures = new Map<string, MfaFailureState>();
/** When ACCOUNT's sessions in the system realm were revoked, in seconds; 0 = never. */
let systemRevokedAt = 0;
const totp = createTotpService({
	start: (_realmId, userId, secret, signedInAt) => {
		if (signedInAt <= systemRevokedAt) return Promise.resolve({ ok: false });
		if (factors.get(userId)?.confirmed === true) return Promise.resolve({ ok: false });
		factors.set(userId, { secret, confirmed: false });
		return Promise.resolve({ ok: true });
	},
	attempt: (_realmId, userId, code, signedInAt) => {
		const now = new Date();
		if (signedInAt <= systemRevokedAt) {
			return Promise.resolve({ ok: false, reason: 'revoked' as const });
		}
		if (!mfaAttemptAllowed(mfaFailures.get(userId), now).allowed) {
			return Promise.resolve({
				ok: false,
				reason: 'rate_limited' as const,
				retryAfterSeconds: 840,
			});
		}
		const factor = factors.get(userId);
		if (factor === undefined)
			return Promise.resolve({ ok: false, reason: 'not_enrolled' as const });
		const step = verifyTotp(factor.secret, code, { now, lastUsedStep: factor.lastUsedStep });
		if (step === undefined) {
			mfaFailures.set(userId, afterMfaFailure(mfaFailures.get(userId), now));
			return Promise.resolve({ ok: false, reason: 'invalid_code' as const });
		}
		const enrolled = !factor.confirmed;
		factors.set(userId, { secret: factor.secret, lastUsedStep: step, confirmed: true });
		mfaFailures.delete(userId);
		return Promise.resolve({ ok: true, enrolled });
	},
	accountLabel: () => Promise.resolve(ACCOUNT.email),
});

const challenges = createChallenges([randomToken()]);
/** The last challenge that the idp made. */
let issued: ReturnType<typeof challenges.create> | undefined;

let registry: ProviderRegistry;

beforeAll(async () => {
	// acme allows registration; beta does not (test-support).
	const providers = new Map([
		[
			'acme',
			await testRealmProvider('acme', undefined, undefined, (sub) =>
				sub === ACCOUNT.id ? { ...ACCOUNT, sessionsRevokedAt } : undefined,
			),
		],
		['beta', await testRealmProvider('beta')],
		[
			'system',
			await testRealmProvider('system', undefined, {
				required: true,
				hasFactor: (accountId) =>
					Promise.resolve(factors.get(accountId)?.confirmed === true),
			}),
		],
	]);
	registry = createProviderRegistry({
		load: (realm) => Promise.resolve(providers.get(realm)),
	});
	const hash = await hashPassword(PASSWORD);
	storedHash = hash;
	const passwords = await createPasswordAuthenticator({
		findLogin: (_realmId, email) =>
			Promise.resolve(
				email === ACCOUNT.email
					? {
							userId: ACCOUNT.id,
							hash,
							active: true,
							readAt: Math.floor(Date.now() / 1000),
						}
					: undefined,
			),
		currentHash: () => Promise.resolve(hash),
		rehash: () => Promise.resolve(),
	});
	const logger = createLogger({
		service: 'idp-test',
		level: 'fatal',
		destination: new Writable({
			write: (_c, _e, done) => {
				done();
			},
		}),
	});
	apps = await createIdpApps(
		{ trustedProxyCidrs: [] },
		logger,
		{ extensions: [] },
		{
			registry,
			publicAuthUrl: PUBLIC_AUTH_URL,
			interaction: {
				passwords,
				passwordWork: {
					run: <T>(task: () => Promise<T>) =>
						saturated ? Promise.resolve(BUSY) : task(),
				},
				login: (event) => {
					events.push(event);
					return Promise.resolve();
				},
				registration: createRegistration({
					blocklist: createBlocklist([]),
					isInvited: () => Promise.reject(new Error('open registration')),
					refused: () => Promise.reject(new Error('open registration')),
					register: (input) => {
						registered.push(input);
						return Promise.resolve();
					},
				}),
				limits: {
					signIn: (...args) => limits.signIn(...args),
					allow: (...args) => limits.allow(...args),
				},
				challenges: {
					...challenges,
					create: (what) => (issued = challenges.create(what)),
				},
				limited: (event) => {
					limitEvents.push(event);
					return Promise.resolve();
				},
				emailVerification: await createEmailVerification({
					verify: async (realmId, token, checkPassword, request) => {
						origins.push(request);
						if (realmId !== 'acme-id' || token !== VERIFY_TOKEN) {
							return { ok: false, reason: 'invalid_token' };
						}
						return (await checkPassword(hash))
							? { ok: true, userId: ACCOUNT.id }
							: { ok: false, reason: 'wrong_password' };
					},
				}),
				totp,
				passwordReset: createPasswordReset({
					blocklist: createBlocklist([]),
					request: (_realmId, email, request) => {
						origins.push(request);
						resetRequests.push(email);
						return Promise.resolve();
					},
					complete: async (realmId, token, choose, request) => {
						origins.push(request);
						if (realmId !== 'acme-id' || token !== RESET_TOKEN) {
							return { ok: false, reason: 'invalid_token' };
						}
						const chosen = await choose(storedHash);
						if (!chosen.ok) return chosen;
						storedHash = chosen.hash;
						return { ok: true, userId: ACCOUNT.id };
					},
				}),
			},
		},
	);
	app = apps.publicApp;
	internal = apps.internalApp;
}, 60_000);

afterAll(async () => {
	await apps.close();
});

beforeEach(() => {
	events.length = 0;
	limitEvents.length = 0;
	origins.length = 0;
	limits = createAttemptLimits();
});

function cookieHeader(setCookie: string | string[] | undefined): string {
	return ([] as string[])
		.concat(setCookie ?? [])
		.map((cookie) => cookie.slice(0, cookie.indexOf(';')))
		.join('; ');
}

function mergeCookies(...headers: string[]): string {
	const jar = new Map<string, string>();
	for (const pair of headers.flatMap((header) => header.split('; ')).filter(Boolean)) {
		jar.set(pair.slice(0, pair.indexOf('=')), pair);
	}
	return [...jar.values()].join('; ');
}

/** Starts an authorization request; returns the interaction uid and its cookies. */
async function start(
	clientId = 'web',
	scope = 'openid email',
	realm = 'acme',
	extra: Record<string, string> = {},
) {
	const query = new URLSearchParams({
		client_id: clientId,
		redirect_uri: REDIRECT_URI,
		scope,
		state: 's',
		response_type: 'code',
		code_challenge: CHALLENGE,
		code_challenge_method: 'S256',
		...extra,
	});
	const response = await app.inject({
		method: 'GET',
		url: `/realms/${realm}/protocol/openid-connect/auth?${query.toString()}`,
	});
	const uid = /\/interaction\/([\w-]+)$/.exec(response.headers.location ?? '')?.[1] ?? '';
	return { uid, cookie: cookieHeader(response.headers['set-cookie']) };
}

function post(
	uid: string,
	step: string,
	body: unknown,
	cookie: string,
	headers: Record<string, string> = {},
	realm = 'acme',
) {
	return app.inject({
		method: 'POST',
		url: `/realms/${realm}/interaction/${uid}/api/${step}`,
		headers: {
			origin: PUBLIC_AUTH_URL,
			'content-type': 'application/json',
			cookie,
			...headers,
		},
		payload: JSON.stringify(body),
	});
}

/** Follows a redirectTo back into the provider (the browser's location.assign). */
function resume(redirectTo: string, cookie: string) {
	return app.inject({ method: 'GET', url: new URL(redirectTo).pathname, headers: { cookie } });
}

describe('SEC-SESS-03: only same-origin JSON calls change state', () => {
	it.each([
		['no Origin', { origin: '' }, 403],
		['another Origin', { origin: 'https://evil.example' }, 403],
		['the http origin', { origin: 'http://auth.example.test' }, 403],
		['a form post', { 'content-type': 'application/x-www-form-urlencoded' }, 403],
		['text/plain', { 'content-type': 'text/plain' }, 415],
	])('refuses %s', async (_name, headers, status) => {
		const { uid, cookie } = await start();
		const response = await post(
			uid,
			'password',
			{ email: ACCOUNT.email, password: PASSWORD },
			cookie,
			headers,
		);
		expect([status, 415]).toContain(response.statusCode);
		expect(response.statusCode).not.toBe(200);
		expect(events).toEqual([]);
	});
});

describe('SEC-AUTH-05: a saturated instance turns password work away (A15)', () => {
	it('answers 503 rate_limited with Retry-After to sign-in and registration, without hashing', async () => {
		saturated = true;
		try {
			const before = { events: events.length, registered: registered.length };
			const first = await start();
			const signIn = await post(
				first.uid,
				'password',
				{ email: ACCOUNT.email, password: PASSWORD },
				first.cookie,
			);
			const second = await start();
			const register = await post(
				second.uid,
				'register',
				{ email: 'new@example.test', password: PASSWORD },
				second.cookie,
			);
			for (const response of [signIn, register]) {
				expect(response.statusCode).toBe(503);
				expect(response.json()).toEqual({ error: 'rate_limited' });
				expect(response.headers['retry-after']).toBe('1');
			}
			expect({ events: events.length, registered: registered.length }).toEqual(before);
		} finally {
			saturated = false;
		}
	});
});

describe('POST password', () => {
	it('SEC-AUTH-03: unknown e-mail and wrong password get the same status and body', async () => {
		const first = await start();
		const unknown = await post(
			first.uid,
			'password',
			{ email: 'nobody@example.test', password: PASSWORD },
			first.cookie,
		);
		const second = await start();
		const wrong = await post(
			second.uid,
			'password',
			{ email: ACCOUNT.email, password: 'wrong-password-1' },
			second.cookie,
		);
		expect(unknown.statusCode).toBe(401);
		expect(wrong.statusCode).toBe(401);
		expect(unknown.body).toBe(wrong.body);
		expect(unknown.json()).toEqual({ error: 'invalid_credentials' });
		const headerNames = (response: typeof unknown) => Object.keys(response.headers).sort();
		expect(headerNames(unknown)).toEqual(headerNames(wrong));
		// Audited with the reason, never with the typed e-mail.
		expect(events.map(({ outcome, reason, userId }) => ({ outcome, reason, userId }))).toEqual([
			{ outcome: 'failure', reason: 'unknown_account', userId: undefined },
			{ outcome: 'failure', reason: 'wrong_password', userId: ACCOUNT.id },
		]);
		expect(JSON.stringify(events)).not.toContain('nobody@example.test');
	});

	it('signs in and continues the authorization; a first-party client gets a code', async () => {
		const { uid, cookie } = await start();
		const response = await post(
			uid,
			'password',
			{ email: ACCOUNT.email, password: PASSWORD },
			cookie,
		);
		expect(response.statusCode).toBe(200);
		const { redirectTo } = response.json<{ redirectTo: string }>();
		expect(redirectTo).toBe(`${PUBLIC_AUTH_URL}${AUTH}/${uid}`);
		expect(events).toEqual([
			expect.objectContaining({
				outcome: 'success',
				userId: ACCOUNT.id,
				clientId: 'web',
				realmId: 'acme-id',
			}),
		]);
		const resumed = await resume(redirectTo, cookie);
		expect(resumed.statusCode).toBe(303);
		expect(new URL(resumed.headers.location ?? '').searchParams.get('code')).toEqual(
			expect.any(String),
		);
	});

	it('SEC-AUTH-07: a password checked before the sessions were revoked does not sign in after', async () => {
		const { uid, cookie } = await start();
		const login = await post(
			uid,
			'password',
			{ email: ACCOUNT.email, password: PASSWORD },
			cookie,
		);
		const { redirectTo } = login.json<{ redirectTo: string }>();
		try {
			sessionsRevokedAt = new Date();
			// The browser comes back in a later second than the revocation.
			await new Promise((done) => setTimeout(done, 1_100));
			const resumed = await resume(redirectTo, cookie);
			expect(resumed.headers.location).toMatch(/^\/realms\/acme\/interaction\/[\w-]+$/);
		} finally {
			sessionsRevokedAt = null;
		}
	});

	it('refuses malformed bodies and steps that are not due', async () => {
		const { uid, cookie } = await start();
		expect((await post(uid, 'password', { email: ACCOUNT.email }, cookie)).json()).toEqual({
			error: 'invalid_request',
		});
		expect((await post(uid, 'totp', { code: '123456' }, cookie)).json()).toEqual({
			error: 'invalid_request',
		});
	});

	it('needs the interaction cookie of this very interaction', async () => {
		const first = await start();
		const second = await start();
		const body = { email: ACCOUNT.email, password: PASSWORD };
		for (const response of [
			await post(first.uid, 'password', body, ''),
			await post(first.uid, 'password', body, second.cookie),
		]) {
			expect(response.statusCode).toBe(400);
			expect(response.json()).toEqual({ error: 'interaction_expired' });
		}
		const unknownRealm = await app.inject({
			method: 'POST',
			url: `/realms/nobody/interaction/${first.uid}/api/password`,
			headers: {
				origin: PUBLIC_AUTH_URL,
				'content-type': 'application/json',
				cookie: first.cookie,
			},
			payload: JSON.stringify(body),
		});
		expect(unknownRealm.statusCode).toBe(404);
		expect(events).toEqual([]);
	});
});

describe('consent', () => {
	it('nobody can consent: a client that would need it gets no code (ADR-0023)', async () => {
		const { uid, cookie } = await start('demo', 'openid email');
		const login = await post(
			uid,
			'password',
			{ email: ACCOUNT.email, password: PASSWORD },
			cookie,
		);
		const next = await resume(login.json<{ redirectTo: string }>().redirectTo, cookie);
		const at = /\/interaction\/([\w-]+)$/.exec(next.headers.location ?? '')?.[1] ?? '';
		// Like a browser: newer cookies replace older ones of the same name.
		const jar = mergeCookies(cookie, cookieHeader(next.headers['set-cookie']));
		const details = await internal.inject({
			method: 'GET',
			url: `/realms/acme/interaction/${at}`,
			headers: { cookie: jar },
		});
		expect(details.json()).toMatchObject({ prompt: { name: 'consent' } });
		expect((await post(at, 'consent', {}, jar)).statusCode).toBe(404);
	});
});

describe('interaction details', () => {
	it('leave out a login_hint longer than the contract, which the login app would refuse', async () => {
		const hinted = async (hint: string) => {
			const { uid, cookie } = await start('web', 'openid', 'acme', { login_hint: hint });
			const response = await internal.inject({
				method: 'GET',
				url: `/realms/acme/interaction/${uid}`,
				headers: { cookie },
			});
			return interactionDetails.parse(response.json()).params.loginHint;
		};
		expect(await hinted('ada@example.test')).toBe('ada@example.test');
		expect(await hinted('x'.repeat(255))).toBeUndefined();
	});

	it('are served on the internal listener only', async () => {
		const { uid, cookie } = await start();
		const details = await internal.inject({
			method: 'GET',
			url: `/realms/acme/interaction/${uid}`,
			headers: { cookie },
		});
		expect(details.statusCode).toBe(200);
		expect(details.json()).toMatchObject({
			uid,
			prompt: { name: 'login' },
			client: { clientId: 'web' },
		});
		const onPublic = await app.inject({
			method: 'GET',
			url: `/realms/acme/interaction/${uid}`,
			headers: { cookie },
		});
		expect(onPublic.statusCode).toBe(404);
		const noCookie = await internal.inject({
			method: 'GET',
			url: `/realms/acme/interaction/${uid}`,
		});
		expect(noCookie.json()).toEqual({ error: 'interaction_expired' });
	});
});

describe('POST register (B1.14)', () => {
	const strong = 'correct horse battery staple';

	it('SEC-AUTH-03: answers check_inbox for any acceptable request, new or taken e-mail', async () => {
		registered.length = 0;
		const first = await start();
		const fresh = await post(
			first.uid,
			'register',
			{ email: 'new@example.test', password: strong },
			first.cookie,
		);
		const second = await start();
		const taken = await post(
			second.uid,
			'register',
			{ email: ACCOUNT.email, password: strong },
			second.cookie,
		);
		expect(fresh.statusCode).toBe(200);
		expect(taken.statusCode).toBe(200);
		expect(fresh.body).toBe(taken.body);
		expect(fresh.json()).toEqual({ result: 'check_inbox' });
		expect(registered.map((input) => input.email)).toEqual(['new@example.test', ACCOUNT.email]);
		expect(registered[0]?.passwordHash).toMatch(/^\$argon2id\$/);
	});

	it('SEC-AUTH-02: tells why a password is too weak', async () => {
		const { uid, cookie } = await start();
		const response = await post(
			uid,
			'register',
			{ email: 'new@example.test', password: 'short' },
			cookie,
		);
		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: 'weak_password', reason: 'too_short' });
	});

	it('does not exist in a realm that does not allow registration', async () => {
		const { uid, cookie } = await start('web', 'openid', 'beta');
		const response = await post(
			uid,
			'register',
			{ email: 'new@example.test', password: strong },
			cookie,
			{},
			'beta',
		);
		expect(response.statusCode).toBe(404);
		expect(response.json()).toEqual({ error: 'not_found' });
	});

	it('refuses malformed bodies and needs the interaction', async () => {
		const { uid, cookie } = await start();
		expect((await post(uid, 'register', { email: 'a@example.test' }, cookie)).json()).toEqual({
			error: 'invalid_request',
		});
		expect(
			(await post(uid, 'register', { email: 'a@example.test', password: strong }, '')).json(),
		).toEqual({
			error: 'interaction_expired',
		});
	});
});

describe('POST account/verify-email (internal listener)', () => {
	function verify(token: unknown, realm = 'acme', target = internal, password = PASSWORD) {
		return target.inject({
			method: 'POST',
			url: `/realms/${realm}/account/verify-email`,
			headers: { 'content-type': 'application/json' },
			payload: JSON.stringify({ token, password }),
		});
	}

	it('SEC-AUTH-06: verifies with a valid token, answers invalid_token otherwise', async () => {
		expect((await verify(VERIFY_TOKEN)).json()).toEqual({ result: 'email_verified' });
		const bad = await verify(randomToken());
		expect(bad.statusCode).toBe(400);
		expect(bad.json()).toEqual({ error: 'invalid_token' });
	});

	it('SEC-AUTH-12: refuses a valid link without the password of the account', async () => {
		const refused = await verify(VERIFY_TOKEN, 'acme', internal, `${PASSWORD}-other`);
		expect(refused.statusCode).toBe(401);
		expect(refused.json()).toEqual({ error: 'invalid_credentials' });
	});

	it('refuses malformed bodies and unknown realms, and is not on the public listener', async () => {
		expect((await verify(42)).json()).toEqual({ error: 'invalid_request' });
		expect((await verify(VERIFY_TOKEN, 'nobody')).statusCode).toBe(404);
		expect((await verify(VERIFY_TOKEN, 'acme', app)).statusCode).not.toBe(200);
	});
});

describe('POST account/password-reset (internal listener, B1.15)', () => {
	function call(step: string, body: unknown, realm = 'acme', target = internal) {
		return target.inject({
			method: 'POST',
			url: `/realms/${realm}/account/password-reset/${step}`,
			headers: { 'content-type': 'application/json' },
			payload: JSON.stringify(body),
		});
	}

	it('SEC-AUTH-03: a request answers check_inbox for known and unknown addresses alike', async () => {
		const known = await call('request', { email: ACCOUNT.email });
		const unknown = await call('request', { email: 'ghost@example.test' });
		expect(known.statusCode).toBe(200);
		expect(known.body).toBe(unknown.body);
		expect(known.json()).toEqual({ result: 'check_inbox' });
		expect(resetRequests).toEqual([ACCOUNT.email, 'ghost@example.test']);
	});

	it('completes with a valid token and an acceptable, different password', async () => {
		expect((await call('complete', { token: RESET_TOKEN, password: PASSWORD })).json()).toEqual(
			{
				error: 'weak_password',
				reason: 'same_as_previous',
			},
		);
		expect((await call('complete', { token: RESET_TOKEN, password: 'short' })).json()).toEqual({
			error: 'weak_password',
			reason: 'too_short',
		});
		const bad = await call('complete', {
			token: randomToken(),
			password: 'a brand new passphrase here',
		});
		expect(bad.statusCode).toBe(400);
		expect(bad.json()).toEqual({ error: 'invalid_token' });
		const done = await call('complete', {
			token: RESET_TOKEN,
			password: 'a brand new passphrase here',
		});
		expect(done.statusCode).toBe(200);
		expect(done.json()).toEqual({ result: 'password_changed' });
	});

	it('refuses malformed bodies and unknown realms, and is not on the public listener', async () => {
		expect((await call('request', {})).json()).toEqual({ error: 'invalid_request' });
		expect((await call('complete', { token: RESET_TOKEN })).json()).toEqual({
			error: 'invalid_request',
		});
		expect((await call('request', { email: ACCOUNT.email }, 'nobody')).statusCode).toBe(404);
		expect(
			(await call('complete', { token: RESET_TOKEN, password: 'x' }, 'nobody')).statusCode,
		).toBe(404);
		expect((await call('request', { email: ACCOUNT.email }, 'acme', app)).statusCode).not.toBe(
			200,
		);
	});
});

describe('SEC-AUTH-04: rate limits (B1.12)', () => {
	const account = (action: string, body: unknown, headers: Record<string, string> = {}) =>
		internal.inject({
			method: 'POST',
			url: `/realms/acme/account/${action}`,
			headers: { 'content-type': 'application/json', ...headers },
			payload: JSON.stringify(body),
		});

	it('SEC-AUTH-04: stops guessing before the password is checked, alike for unknown accounts', async () => {
		const { uid, cookie } = await start();
		const answers = [];
		for (const email of [ACCOUNT.email, 'ghost@example.test']) {
			for (let index = 0; index < 5; index += 1) {
				const wrong = { email, password: 'not the password' };
				expect((await post(uid, 'password', wrong, cookie)).statusCode).toBe(401);
			}
			events.length = 0;
			// Now even the right password has to wait.
			const refused = await post(uid, 'password', { email, password: PASSWORD }, cookie);
			expect(refused.statusCode).toBe(429);
			expect(refused.headers['retry-after']).toBe('30');
			expect(events).toEqual([]);
			answers.push(refused.body);
		}
		expect(answers[0]).toBe('{"error":"rate_limited"}');
		expect(answers[1]).toBe(answers[0]);
		expect(limitEvents[0]).toMatchObject({ realmId: 'acme-id', limit: 'sign_in' });
		expect(JSON.stringify(limitEvents)).not.toContain('@');
	});

	/** What the page does with the answer. */
	function proofFor(body: string) {
		if (issued === undefined) throw new Error('no challenge was made');
		// The answer holds it as it was made; the hashes below start from our own copy, or CodeQL takes the
		// answer to a password for the password.
		expect(challengeRequired.parse(JSON.parse(body)).challenge).toEqual(issued);
		const { salt, challenge, expires, signature } = issued;
		let number = 0;
		while (Buffer.from(sha256(`${salt}.${String(number)}`)).toString('hex') !== challenge)
			number += 1;
		return { salt, number, expires, signature };
	}

	it('SEC-AUTH-04: asks for a proof of work after many failures, alike for unknown accounts', async () => {
		const { uid, cookie } = await start();
		for (const email of [ACCOUNT.email, 'ghost@example.test']) {
			limits = createAttemptLimits();
			// From elsewhere: the page's own address has made no mistake yet.
			for (let index = 0; index < 10; index += 1) {
				const attempt = await limits.signIn({
					realmId: 'acme-id',
					subject: email,
					address: `198.51.100.${String(index)}`,
				});
				if (attempt.allowed) await attempt.failed();
			}
			events.length = 0;
			const right = { email, password: PASSWORD };
			const asked = await post(uid, 'password', right, cookie);
			expect(asked.statusCode).toBe(403);
			expect(events).toEqual([]);
			// SEC-DATA-05: what stops at the challenge is in the audit log too.
			expect(limitEvents.splice(0)).toMatchObject([
				{ realmId: 'acme-id', limit: 'sign_in', challenged: true },
			]);
			// The password is checked only with a proof, and one proof is good for one try.
			const proof = proofFor(asked.body);
			const wrong = { ...right, password: 'not the password', proof };
			expect((await post(uid, 'password', wrong, cookie)).statusCode).toBe(401);
			const again = await post(uid, 'password', { ...right, proof }, cookie);
			expect(again.statusCode).toBe(403);
			const next = await post(
				uid,
				'password',
				{ ...right, proof: proofFor(again.body) },
				cookie,
			);
			expect(next.statusCode).toBe(email === ACCOUNT.email ? 200 : 401);
		}
	});

	it('SEC-AUTH-04: asks for one before many registrations and resets too', async () => {
		const { uid, cookie } = await start();
		const one = (index: number) => `n${String(index)}@example.test`;
		for (let index = 0; index < 10; index += 1) {
			await post(uid, 'register', { email: one(index), password: 'short' }, cookie);
		}
		registered.length = 0;
		const body = { email: one(50), password: 'seven pears sing' };
		const asked = await post(uid, 'register', body, cookie);
		expect(asked.statusCode).toBe(403);
		expect(registered).toEqual([]);
		const done = await post(uid, 'register', { ...body, proof: proofFor(asked.body) }, cookie);
		expect([done.statusCode, registered.length]).toEqual([200, 1]);

		const client = { 'x-vrata-client-ip': '203.0.113.7' };
		const reset = (email: string, proof?: object) =>
			account('password-reset/request', { email, proof }, client);
		for (let index = 0; index < 10; index += 1) await reset(one(index));
		resetRequests.length = 0;
		const refused = await reset(one(50));
		expect([refused.statusCode, resetRequests]).toEqual([403, []]);
		expect((await reset(one(50), proofFor(refused.body))).statusCode).toBe(200);
		expect(resetRequests).toEqual([one(50)]);
	});

	it('SEC-AUTH-05: a busy server does not use up the attempts of the user', async () => {
		const { uid, cookie } = await start();
		const right = { email: ACCOUNT.email, password: PASSWORD };
		saturated = true;
		try {
			for (let index = 0; index < 8; index += 1) {
				expect((await post(uid, 'password', right, cookie)).statusCode).toBe(503);
			}
		} finally {
			saturated = false;
		}
		expect((await post(uid, 'password', right, cookie)).statusCode).toBe(200);
	});

	it('SEC-AUTH-04: limits registrations with one e-mail', async () => {
		const { uid, cookie } = await start();
		const body = { email: 'often@example.test', password: 'short' };
		for (let index = 0; index < 10; index += 1) {
			expect((await post(uid, 'register', body, cookie)).statusCode).toBe(400);
		}
		expect((await post(uid, 'register', body, cookie)).statusCode).toBe(429);
	});

	it.each([
		['password-reset/request', { email: 'ghost@example.test' }, 5],
		['password-reset/complete', { token: 'x', password: 'short' }, 10],
		['verify-email', { token: 'x', password: 'short' }, 10],
	])('SEC-AUTH-04: limits %s', async (action, body, count) => {
		const client = { 'x-vrata-client-ip': '203.0.113.7' };
		await Promise.all(Array.from({ length: count }, () => account(action, body, client)));
		const refused = await account(action, body, client);
		expect(refused.statusCode).toBe(429);
		expect(refused.json()).toEqual({ error: 'rate_limited' });
		// Somebody else is not affected.
		const other = await account(action, body, { 'x-vrata-client-ip': '203.0.113.8' });
		expect(other.statusCode).not.toBe(429);
	});

	it('SEC-DATA-05: records the browser that the login app names, for every account action', async () => {
		const headers = { 'x-vrata-client-ip': '2001:db8::7', 'user-agent': 'Browser/1' };
		const password = 'seven pears sing';
		await account('password-reset/request', { email: ACCOUNT.email }, headers);
		await account('password-reset/complete', { token: randomToken(), password }, headers);
		await account('verify-email', { token: randomToken(), password }, headers);
		expect(origins).toEqual(
			Array.from({ length: 3 }, () => ({ ip: '2001:db8::7', userAgent: 'Browser/1' })),
		);
	});

	it('SEC-NET-04: takes no address that is not one, and none on the public listener', async () => {
		await account(
			'password-reset/request',
			{ email: ACCOUNT.email },
			{ 'x-vrata-client-ip': '203.0.113.7, 10.0.0.1' },
		);
		expect(origins[0]).not.toHaveProperty('ip');
		const { uid, cookie } = await start();
		const wrong = { email: ACCOUNT.email, password: 'not the password' };
		await post(uid, 'password', wrong, cookie, { 'x-vrata-client-ip': '203.0.113.7' });
		expect(events[0]?.ip).toBe('127.0.0.1');
	});
});

describe('TOTP second factor in the system realm (B1.16)', () => {
	/** Signs in with the password and follows the redirect to the next interaction. */
	async function afterPassword() {
		const first = await start('web', 'openid email', 'system');
		const login = await post(
			first.uid,
			'password',
			{ email: ACCOUNT.email, password: PASSWORD },
			first.cookie,
			{},
			'system',
		);
		expect(login.statusCode).toBe(200);
		const resumed = await resume(login.json<{ redirectTo: string }>().redirectTo, first.cookie);
		const uid = /\/interaction\/([\w-]+)$/.exec(resumed.headers.location ?? '')?.[1] ?? '';
		return {
			uid,
			cookie: mergeCookies(first.cookie, cookieHeader(resumed.headers['set-cookie'])),
		};
	}
	const details = (uid: string, cookie: string) =>
		internal.inject({
			method: 'GET',
			url: `/realms/system/interaction/${uid}`,
			headers: { cookie },
		});
	const send = (uid: string, step: string, body: unknown, cookie: string) =>
		post(uid, step, body, cookie, {}, 'system');
	const now = () => totpStep(new Date());

	async function idTokenClaims(location: string) {
		const code = new URL(location).searchParams.get('code') ?? '';
		const response = await app.inject({
			method: 'POST',
			url: '/realms/system/protocol/openid-connect/token',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			payload: new URLSearchParams({
				grant_type: 'authorization_code',
				code,
				redirect_uri: REDIRECT_URI,
				client_id: 'web',
				client_secret: FORM_SECRETS['web'] ?? '',
				code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
			}).toString(),
		});
		const idToken = response.json<{ id_token: string }>().id_token;
		return JSON.parse(
			Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString(),
		) as Record<string, unknown>;
	}

	it('SEC-AUTH-11: a password alone never yields a code; enrollment, then a valid code, does', async () => {
		factors.clear();
		const { uid, cookie } = await afterPassword();
		expect(uid).not.toBe('');
		expect((await details(uid, cookie)).json()).toMatchObject({
			prompt: { name: 'mfa', reasons: ['mfa_enrollment_required'] },
		});
		// Other steps are refused in the mfa interaction.
		expect(
			(await send(uid, 'password', { email: ACCOUNT.email, password: PASSWORD }, cookie))
				.statusCode,
		).toBe(400);
		expect((await send(uid, 'consent', {}, cookie)).statusCode).toBe(404);

		const enrollment = await send(uid, 'totp/enroll', {}, cookie);
		expect(enrollment.statusCode).toBe(200);
		const { secret, uri } = enrollment.json<{ secret: string; uri: string }>();
		expect(secret).toMatch(/^[A-Z2-7]{32}$/);
		expect(uri).toContain(`secret=${secret}`);
		const factor = factors.get(ACCOUNT.id);
		if (factor === undefined) throw new Error('no factor');

		expect((await send(uid, 'totp', { code: '000000' }, cookie)).json()).toEqual({
			error: 'invalid_credentials',
		});
		const code = totpCode(factor.secret, now());
		const done = await send(
			uid,
			'totp',
			{ code: `${code.slice(0, 3)} ${code.slice(3)}` },
			cookie,
		);
		expect(done.statusCode).toBe(200);
		const final = await resume(done.json<{ redirectTo: string }>().redirectTo, cookie);
		expect(final.statusCode).toBe(303);
		const claims = await idTokenClaims(final.headers.location ?? '');
		expect(claims).toMatchObject({ sub: ACCOUNT.id, acr: 'vrata:loa:2', amr: ['pwd', 'otp'] });
	});

	it('SEC-AUTH-08: an enrolled user is asked for a code, which works once', async () => {
		const factor = factors.get(ACCOUNT.id);
		if (factor?.confirmed !== true) throw new Error('enroll first');
		const { uid, cookie } = await afterPassword();
		expect((await details(uid, cookie)).json()).toMatchObject({
			prompt: { name: 'mfa', reasons: ['mfa_required'] },
		});
		// Enrollment is closed once a factor exists.
		expect((await send(uid, 'totp/enroll', {}, cookie)).statusCode).toBe(400);
		// The code used at enrollment is spent; the next step's code works once. Counted from the used
		// step, not from now: another 30-second step may have begun since.
		const used = factor.lastUsedStep ?? 0;
		const spent = totpCode(factor.secret, used);
		expect((await send(uid, 'totp', { code: spent }, cookie)).statusCode).toBe(401);
		const next = totpCode(factor.secret, used + 1);
		expect((await send(uid, 'totp', { code: next }, cookie)).statusCode).toBe(200);
	});

	it('SEC-AUTH-08: 5 wrong codes lock the second step, even for the right code', async () => {
		const factor = factors.get(ACCOUNT.id);
		if (factor === undefined) throw new Error('enroll first');
		mfaFailures.clear();
		const { uid, cookie } = await afterPassword();
		for (let i = 0; i < 5; i += 1) {
			expect((await send(uid, 'totp', { code: '000000' }, cookie)).statusCode).toBe(401);
		}
		const locked = await send(uid, 'totp', { code: totpCode(factor.secret, now()) }, cookie);
		expect(locked.statusCode).toBe(429);
		expect(locked.json()).toEqual({ error: 'rate_limited' });
		expect(locked.headers['retry-after']).toBe('840');
		mfaFailures.clear();
	});

	it('says that the sign-in has expired when it ends while the code is checked', async () => {
		const system = (await registry.get('system'))?.provider;
		const factor = factors.get(ACCOUNT.id);
		if (system === undefined || factor === undefined) throw new Error('enroll first');
		const { uid, cookie } = await afterPassword();
		factors.set(ACCOUNT.id, { ...factor, lastUsedStep: 0 });
		const gone = vi
			.spyOn(system, 'interactionResult')
			.mockRejectedValueOnce(new errors.SessionNotFound('interaction session not found'));
		const answer = await send(uid, 'totp', { code: totpCode(factor.secret, now()) }, cookie);
		gone.mockRestore();
		expect([answer.statusCode, answer.json()]).toEqual([400, { error: 'interaction_expired' }]);
	});

	it('SEC-SESS-05: the second factor keeps the time of the sign-in and needs its session', async () => {
		const system = (await registry.get('system'))?.provider;
		if (system === undefined) throw new Error('no provider');
		const enrolled = factors.get(ACCOUNT.id);
		if (enrolled === undefined) throw new Error('enroll first');
		type Session = InstanceType<RealmProvider['provider']['Session']>;
		const step = async (change: (session: Session) => Promise<void>) => {
			factors.set(ACCOUNT.id, { ...enrolled, lastUsedStep: 0 });
			const { uid, cookie } = await afterPassword();
			const id = /vrata-system-session=([^;]+)/.exec(cookie)?.[1] ?? '';
			const session = await system.Session.find(id);
			if (session === undefined) throw new Error('no session');
			await change(session);
			const code = totpCode(enrolled.secret, now());
			return { cookie, response: await send(uid, 'totp', { code }, cookie) };
		};
		const signedInAt = Math.floor(Date.now() / 1000) - 3_600;
		const { cookie, response } = await step(async (session) => {
			session.loginTs = signedInAt;
			await session.persist();
		});
		const final = await resume(response.json<{ redirectTo: string }>().redirectTo, cookie);
		expect(new URL(final.headers.location ?? '').searchParams.has('code')).toBe(true);
		const after = mergeCookies(cookie, cookieHeader(final.headers['set-cookie']));
		const id = /vrata-system-session=([^;]+)/.exec(after)?.[1] ?? '';
		expect(await system.Session.find(id)).toMatchObject({
			loginTs: signedInAt,
			amr: ['pwd', 'otp'],
		});

		const revoked = await step((session) => session.destroy());
		expect(revoked.response.json()).toEqual({ error: 'interaction_expired' });
	});

	it('SEC-AUTH-07: a revoked sign-in binds no factor, though its session is still there', async () => {
		const before = new Map(factors);
		factors.clear();
		try {
			const { uid, cookie } = await afterPassword();
			systemRevokedAt = Math.floor(Date.now() / 1000);
			expect((await send(uid, 'totp/enroll', {}, cookie)).statusCode).toBe(400);
			const attempt = await send(uid, 'totp', { code: '123456' }, cookie);
			expect(attempt.statusCode).toBe(400);
			expect(attempt.json()).toEqual({ error: 'interaction_expired' });
			expect(factors.size).toBe(0);
		} finally {
			systemRevokedAt = 0;
			for (const [id, factor] of before) factors.set(id, factor);
		}
	});

	it('refuses TOTP calls outside an mfa step and malformed bodies', async () => {
		const { uid, cookie } = await start();
		expect((await post(uid, 'totp', { code: '123456' }, cookie)).statusCode).toBe(400);
		expect((await post(uid, 'totp/enroll', {}, cookie)).statusCode).toBe(400);
		expect((await post(uid, 'totp', { code: 123456 }, cookie)).json()).toEqual({
			error: 'invalid_request',
		});
		expect((await post(uid, 'totp/enroll', { extra: 1 }, cookie)).json()).toEqual({
			error: 'invalid_request',
		});
		expect((await post(uid, 'totp', { code: '123456' }, '')).json()).toEqual({
			error: 'interaction_expired',
		});
		expect((await post(uid, 'totp/enroll', {}, '')).json()).toEqual({
			error: 'interaction_expired',
		});
	});
});
