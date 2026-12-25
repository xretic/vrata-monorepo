// SPDX-License-Identifier: Apache-2.0
// The idp as it runs in production (real configuration, database role, storage), over HTTP: what a
// password reset leaves of the sign-ins that were under way.

import { idpConfig, loadConfigOrExit } from '@vrata/config';
import { hashPassword, loadKeyringFile, randomToken } from '@vrata/crypto';
import { createClient, createDatabase, mintEmailToken, registerUser, schema } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIdpApps, type IdpApps } from '../src/bootstrap.js';
import { createOidcRuntime, type OidcRuntime } from '../src/oidc/runtime.js';
import { connect } from './stack.js';

// RFC 7636 appendix B example pair.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const REDIRECT_URI = 'https://app.example.test/callback';
const CLIENT_ID = `web-${randomToken(16)}`;
const slug = `idp-${randomToken(16)
	.toLowerCase()
	.replace(/[^a-z0-9]/g, '')}`.slice(0, 30);
const OIDC = `/realms/${slug}/protocol/openid-connect`;

const config = loadConfigOrExit(idpConfig);
const admin = connect('vrata_admin');
const worker = connect('vrata_worker');
const idp = createDatabase(config.database);
let runtime: OidcRuntime;
let apps: IdpApps;
let realmId = '';

beforeAll(async () => {
	const [realm] = await admin.db
		.insert(schema.realms)
		.values({ slug, displayName: 'Integration' })
		.returning({ id: schema.realms.id });
	if (realm === undefined) throw new Error('no realm');
	realmId = realm.id;
	await createClient(
		admin.db,
		loadKeyringFile(config.kekFile),
		realmId,
		{
			clientId: CLIENT_ID,
			type: 'public',
			firstParty: true,
			name: 'Web',
			redirectUris: [REDIRECT_URI],
			postLogoutRedirectUris: [],
			grantTypes: ['authorization_code', 'refresh_token'],
		},
		{ adminId: 'integration' },
	);
	const logger = createLogger({ service: 'idp-integration', level: 'warn' });
	runtime = await createOidcRuntime(config, logger);
	// The tests play the proxy, so that every sign-in comes from an address of its own.
	apps = await createIdpApps(
		{ trustedProxyCidrs: ['127.0.0.1/32'] },
		logger,
		{ extensions: [] },
		runtime,
	);
});

afterAll(async () => {
	await apps.close();
	await Promise.all([runtime.close(), idp.close(), admin.close(), worker.close()]);
});

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** What a browser keeps: newer cookies replace older ones of the same name. */
function keep(jar: string, setCookie: string | string[] | undefined): string {
	const cookies = new Map<string, string>();
	const fresh = ([] as string[]).concat(setCookie ?? []).map((cookie) => cookie.split(';', 1)[0]);
	for (const pair of [...jar.split('; '), ...fresh]) {
		if (pair !== undefined && pair !== '') cookies.set(pair.slice(0, pair.indexOf('=')), pair);
	}
	return [...cookies.values()].join('; ');
}

async function authorize(jar: string, scope = 'openid') {
	const query = new URLSearchParams({
		client_id: CLIENT_ID,
		redirect_uri: REDIRECT_URI,
		scope,
		response_type: 'code',
		code_challenge: CHALLENGE,
		code_challenge_method: 'S256',
	});
	const response = await apps.publicApp.inject({
		method: 'GET',
		url: `${OIDC}/auth?${query.toString()}`,
		headers: { cookie: jar },
	});
	expect(response.statusCode).toBe(303);
	const location = response.headers.location ?? '';
	return {
		jar: keep(jar, response.headers['set-cookie']),
		code: new URL(location, config.publicAuthUrl).searchParams.get('code'),
		interaction: /\/interaction\/([\w-]+)$/.exec(location)?.[1],
	};
}

/** SEC-AUTH-04: parallel sign-ins of one account from one address would run into the limits. */
let clients = 0;
function nextAddress(): string {
	clients += 1;
	return `10.${String(Date.now() % 250)}.${String(clients >> 8)}.${String(clients & 255)}`;
}

function password(uid: string, jar: string, email: string, value: string) {
	return apps.publicApp.inject({
		method: 'POST',
		url: `/realms/${slug}/interaction/${uid}/api/password`,
		headers: {
			origin: config.publicAuthUrl,
			'content-type': 'application/json',
			cookie: jar,
			'x-forwarded-for': nextAddress(),
		},
		payload: JSON.stringify({ email, password: value }),
	});
}

/** The browser goes back to the provider after a step. */
async function resume(redirectTo: string, jar: string) {
	const response = await apps.publicApp.inject({
		method: 'GET',
		url: new URL(redirectTo).pathname,
		headers: { cookie: jar },
	});
	return {
		jar: keep(jar, response.headers['set-cookie']),
		code: new URL(response.headers.location ?? '', config.publicAuthUrl).searchParams.get(
			'code',
		),
	};
}

async function signIn(email: string, value: string, scope?: string) {
	const start = await authorize('', scope);
	const login = await password(start.interaction ?? '', start.jar, email, value);
	if (login.statusCode !== 200) return { status: login.statusCode, jar: start.jar, code: null };
	const { redirectTo } = login.json<{ redirectTo: string }>();
	return { status: 200, ...(await resume(redirectTo, start.jar)) };
}

const redeem = (code: string) =>
	apps.publicApp.inject({
		method: 'POST',
		url: `${OIDC}/token`,
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		payload: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			redirect_uri: REDIRECT_URI,
			client_id: CLIENT_ID,
			code_verifier: VERIFIER,
		}).toString(),
	});

async function newUser() {
	const email = `${randomToken(16)}@example.test`;
	const old = `${randomToken()}-old`;
	const { userId } = await registerUser(idp.db, {
		realmId,
		email,
		passwordHash: await hashPassword(old),
	});
	return { userId, email, old, fresh: `${randomToken()}-new` };
}

async function reset(userId: string, value: string) {
	const token = await mintEmailToken(worker.db, realmId, userId, 'reset_password');
	const response = await apps.internalApp.inject({
		method: 'POST',
		url: `/realms/${slug}/account/password-reset/complete`,
		headers: { 'content-type': 'application/json' },
		payload: JSON.stringify({ token, password: value }),
	});
	expect(response.json()).toEqual({ result: 'password_changed' });
}

describe('sign-in on real storage', () => {
	it('password to tokens, and a code used in parallel yields tokens once at most', async () => {
		const user = await newUser();
		expect((await signIn(user.email, 'not-the-password-1')).status).toBe(401);
		const { code } = await signIn(user.email, user.old);
		expect((await redeem(code ?? '')).statusCode).toBe(200);

		const second = await signIn(user.email, user.old);
		const responses = await Promise.all(
			Array.from({ length: 8 }, () => redeem(second.code ?? '')),
		);
		const statuses = responses.map((response) => response.statusCode);
		expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(1);
		expect(statuses.every((status) => status === 200 || status === 400)).toBe(true);
	});
});

/** What breaks parsers, queries, headers and prototypes. */
const HOSTILE = [
	'',
	' ',
	'\u0000',
	'a\u0000b',
	'%00',
	'%zz',
	'\r\nX-Evil: 1',
	'"\'<script>',
	'__proto__',
	'constructor',
	'../../etc/passwd',
	'x'.repeat(3_000),
	'9'.repeat(40),
	'-1',
	'[]',
	'data:text/html,<script>',
	'https://evil.example/',
];

describe('malformed requests', () => {
	const answers: { readonly what: string; readonly status: number; readonly location: string }[] =
		[];
	const send = async (what: string, request: Parameters<IdpApps['publicApp']['inject']>[0]) => {
		const response = await apps.publicApp.inject(request);
		expect(response.headers['x-evil'], what).toBeUndefined();
		answers.push({
			what,
			status: response.statusCode,
			location: response.headers.location ?? '',
		});
	};

	it('are refused: never an internal error, never a redirect to a stranger', async () => {
		const valid = {
			client_id: CLIENT_ID,
			redirect_uri: REDIRECT_URI,
			scope: 'openid',
			response_type: 'code',
			code_challenge: CHALLENGE,
			code_challenge_method: 'S256',
		};
		const more = [
			'state',
			'nonce',
			'prompt',
			'max_age',
			'login_hint',
			'id_token_hint',
			'resource',
		];
		const others = ['acr_values', 'response_mode', 'request', 'request_uri', 'claims'];
		for (const value of HOSTILE) {
			for (const name of [...Object.keys(valid), ...more, ...others]) {
				const query = new URLSearchParams({ ...valid, [name]: value }).toString();
				await send(`auth ${name}`, { method: 'GET', url: `${OIDC}/auth?${query}` });
			}
			for (const endpoint of ['token', 'revoke', 'token/introspect', 'ext/par/request']) {
				for (const name of [
					'client_id',
					'grant_type',
					'code',
					'refresh_token',
					'token',
					'scope',
				]) {
					const form = {
						client_id: CLIENT_ID,
						grant_type: 'refresh_token',
						[name]: value,
					};
					await send(`${endpoint} ${name}`, {
						method: 'POST',
						url: `${OIDC}/${endpoint}`,
						headers: { 'content-type': 'application/x-www-form-urlencoded' },
						payload: new URLSearchParams(form).toString(),
					});
				}
			}
		}
		const { jar, interaction } = await authorize('');
		const bodies = [
			null,
			1,
			[],
			{},
			...HOSTILE.map((value) => ({ email: value, password: value })),
		];
		for (const action of ['password', 'totp', 'totp/enroll', 'register', 'consent']) {
			for (const body of [...bodies, ...HOSTILE.map((code) => ({ code }))]) {
				await send(`interaction ${action}`, {
					method: 'POST',
					url: `/realms/${slug}/interaction/${interaction ?? ''}/api/${action}`,
					headers: {
						origin: config.publicAuthUrl,
						'content-type': 'application/json',
						cookie: jar,
						// Otherwise the limit per address (SEC-AUTH-04) answers most of them.
						'x-forwarded-for': nextAddress(),
					},
					payload: JSON.stringify(body),
				});
			}
		}

		expect(answers.length).toBeGreaterThan(800);
		expect(answers.filter(({ status }) => status >= 500)).toEqual([]);
		const targets = new Set(
			answers
				.filter(({ location }) => location !== '')
				.map(({ location }) => new URL(location, config.publicAuthUrl).origin),
		);
		expect([...targets].sort()).toEqual(
			[new URL(REDIRECT_URI).origin, config.publicAuthUrl].sort(),
		);
	});
});

describe('SEC-AUTH-07: a password reset while the old password is in use', () => {
	it('ends a session that keeps sending requests, and voids the codes it got', async () => {
		for (let round = 0; round < 3; round += 1) {
			const user = await newUser();
			const { jar } = await signIn(user.email, user.old);
			const codes: string[] = [];
			let done = false;
			const poll = async () => {
				while (!done) {
					const { code } = await authorize(jar);
					if (code !== null) codes.push(code);
				}
			};
			const polling = Promise.all(Array.from({ length: 6 }, poll));
			await reset(user.userId, user.fresh);
			done = true;
			await polling;

			expect(codes.length).toBeGreaterThan(0);
			const after = await authorize(jar);
			expect(after.code).toBeNull();
			expect(after.interaction).toBeDefined();
			for (const response of await Promise.all(codes.slice(-20).map(redeem))) {
				expect(response.statusCode).toBe(400);
			}
		}
	});

	it('voids a login whose password was already accepted', async () => {
		const user = await newUser();
		const start = await authorize('');
		const login = await password(start.interaction ?? '', start.jar, user.email, user.old);
		expect(login.statusCode).toBe(200);
		await reset(user.userId, user.fresh);
		await sleep(1_100);
		const { redirectTo } = login.json<{ redirectTo: string }>();
		expect((await resume(redirectTo, start.jar)).code).toBeNull();
	});

	it('no login with the old password that runs alongside survives', async () => {
		const user = await newUser();
		const logins = Array.from({ length: 10 }, async (_, index) => {
			await sleep(index * 40);
			return signIn(user.email, user.old);
		});
		await sleep(120);
		await reset(user.userId, user.fresh);
		for (const login of await Promise.all(logins)) {
			expect([200, 401]).toContain(login.status);
			expect((await authorize(login.jar)).code).toBeNull();
			if (login.code !== null) expect((await redeem(login.code)).statusCode).toBe(400);
		}
		// The owner signs in with the new password; the old one is gone.
		await sleep(1_100);
		expect((await signIn(user.email, user.old)).status).toBe(401);
		const owner = await signIn(user.email, user.fresh);
		expect((await redeem(owner.code ?? '')).statusCode).toBe(200);
		expect((await authorize(owner.jar)).code).not.toBeNull();
	});
});
