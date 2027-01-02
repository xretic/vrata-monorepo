// SPDX-License-Identifier: Apache-2.0
// Two journeys through the running containers (scripts/system-test.mjs), through Caddy and TLS: the first
// administrator from the bootstrap link to managing Vrata, the way the console does it, and the users of a site,
// whose backend calls the API: a seeded one, and a new one from registration to a new password, with the links
// from the e-mails.
//
// Runs inside the admin-api image (`node integration/journey.ts <bootstrap link> <password>`), so it
// has that service's configuration, networks and packages. No test runner: the image has none.

import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adminApiConfig, loadConfigOrExit } from '@vrata/config';
import { randomToken, totpCode, totpStep } from '@vrata/crypto';

const config = loadConfigOrExit(adminApiConfig);
const ISSUER = config.adminIssuer;
const ORIGIN = new URL(ISSUER).origin;
const OIDC = `${ISSUER}/protocol/openid-connect`;
const IDP_INTERNAL = 'http://idp:3010';
const ADMIN_API = 'http://admin-api:3001';
const MAILPIT = 'http://mailpit:8025';
/** Caddy's fixed address (compose.yaml): the only proxy the idp trusts. */
const CADDY = '10.213.0.10';
const RESOURCE = 'urn:vrata:admin-api';
const REDIRECT_URI = 'https://console.localhost/auth/callback';
// RFC 7636 appendix B example pair.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

const steps: string[] = [];
async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
	steps.push(name);
	const result = await work();
	process.stdout.write(`ok    ${name}\n`);
	return result;
}

/** Cookies as a browser keeps them: a newer one replaces the older one of the same name. */
const jar = new Map<string, string>();
async function browser(url: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
	const response = await fetch(url, { ...init, headers, redirect: 'manual' });
	for (const cookie of response.headers.getSetCookie()) {
		const [pair = ''] = cookie.split(';', 1);
		const name = pair.slice(0, pair.indexOf('='));
		const value = pair.slice(name.length + 1);
		if (value === '') jar.delete(name);
		else jar.set(name, value);
	}
	return response;
}

async function json<T>(response: Response, status = 200): Promise<T> {
	const body = await response.text();
	equal(response.status, status, `${response.url}: ${body.slice(0, 300)}`);
	return JSON.parse(body) as T;
}

function location(response: Response): string {
	equal(response.status, 303, `${response.url} should redirect`);
	return new URL(response.headers.get('location') ?? '', ORIGIN).href;
}

const authorize = (extra: Record<string, string> = {}) =>
	browser(
		`${OIDC}/auth?${new URLSearchParams({
			client_id: 'console',
			redirect_uri: REDIRECT_URI,
			response_type: 'code',
			scope: 'openid offline_access admin',
			resource: RESOURCE,
			prompt: 'consent',
			code_challenge: CHALLENGE,
			code_challenge_method: 'S256',
			...extra,
		}).toString()}`,
	);

/** The login app's call to the interaction API of the step the browser is at. */
const interact = (interaction: string, action: string, body: unknown, headers = {}) =>
	browser(`${interaction}/api/${action}`, {
		method: 'POST',
		headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body),
	});

function base32Decode(text: string): Uint8Array {
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
	const bits = Array.from(text, (char) =>
		alphabet.indexOf(char).toString(2).padStart(5, '0'),
	).join('');
	return Uint8Array.from(bits.match(/.{8}/g) ?? [], (byte) => Number.parseInt(byte, 2));
}

interface Tokens {
	readonly access_token: string;
	readonly refresh_token: string;
}
/** What the console and the demo app read, and what the seed gave their clients. */
const clientSecret = (name: string) => readFileSync(`/run/secrets/${name}`, 'utf8').trim();
const basic = (id: string, secret: string) =>
	`Basic ${Buffer.from(`${id}:${encodeURIComponent(secret)}`).toString('base64')}`;
const tokenRequest = (form: Record<string, string>) =>
	fetch(`${OIDC}/token`, {
		method: 'POST',
		headers: { authorization: basic('console', clientSecret('console_client_secret')) },
		body: new URLSearchParams({ resource: RESOURCE, ...form }),
	});
const refresh = (token: string) =>
	tokenRequest({ grant_type: 'refresh_token', refresh_token: token });

const api = (
	path: string,
	token?: string,
	body?: unknown,
	method = body === undefined ? 'GET' : 'POST',
) =>
	fetch(`${ADMIN_API}/v1${path}`, {
		method,
		headers: {
			...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});

/** One pixel. */
const PICTURE =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function journey(link: string): Promise<void> {
	const password = randomToken();
	const email = 'root@example.test';

	await step('the bootstrap link sets the password, once', async () => {
		const url = new URL(link);
		equal(`${url.origin}${url.pathname}`, `${ISSUER}/account/reset-password`);
		const token = new URLSearchParams(url.hash.slice(1)).get('token');
		const complete = () =>
			fetch(`${IDP_INTERNAL}/realms/system/account/password-reset/complete`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ token, password }),
			});
		deepEqual(await json(await complete()), { result: 'password_changed' });
		deepEqual(await json(await complete(), 400), { error: 'invalid_token' });
		// A sign-in in the very second of the reset is void (SEC-AUTH-07); a person is never that fast.
		await new Promise((done) => setTimeout(done, 1_100));
	});

	await step(
		'the edge serves discovery with its own headers and hides the internals',
		async () => {
			const discovery = await browser(`${ISSUER}/.well-known/openid-configuration`);
			match(discovery.headers.get('strict-transport-security') ?? '', /max-age=63072000/);
			equal(discovery.headers.get('server'), null);
			equal((await json<{ issuer: string }>(discovery)).issuer, ISSUER);
			for (const path of ['/healthz', '/readyz', '/metrics']) {
				equal((await browser(`${ORIGIN}${path}`)).status, 404, path);
			}
			// Account actions with a token in the body exist on the internal listener only (SEC-NET-02).
			const outside = await browser(`${ISSUER}/account/password-reset/request`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ email }),
			});
			notEqual(outside.status, 200);
			// Nobody answers there in this test, so this is an error page of Caddy itself (SEC-WEB-02).
			match(outside.headers.get('strict-transport-security') ?? '', /max-age=63072000/);
			equal(outside.headers.get('x-content-type-options'), 'nosniff');
		},
	);

	const next = await step('password, then the authenticator app must be set up', async () => {
		const login = location(await authorize());
		match(login, /\/realms\/system\/interaction\/[\w-]+$/);
		deepEqual(
			await json(await interact(login, 'password', { email, password: 'wrong' }), 401),
			{
				error: 'invalid_credentials',
			},
		);
		equal(
			(await interact(login, 'password', { email, password }, { origin: 'null' })).status,
			403,
		);
		// A client cannot choose the address the audit log records.
		const forged = { 'x-forwarded-for': '203.0.113.9' };
		const accepted = await interact(login, 'password', { email, password }, forged);
		const { redirectTo } = await json<{ redirectTo: string }>(accepted);

		const mfa = location(await browser(redirectTo));
		const enrollment = await json<{ secret: string }>(await interact(mfa, 'totp/enroll', {}));
		const seed = base32Decode(enrollment.secret);
		const confirmed = await interact(mfa, 'totp', {
			code: totpCode(seed, totpStep(new Date())),
		});
		return (await json<{ redirectTo: string }>(confirmed)).redirectTo;
	});

	const tokens = await step('tokens for the console, without a consent screen', async () => {
		const callback = new URL(location(await browser(next)));
		equal(`${callback.origin}${callback.pathname}`, REDIRECT_URI, callback.href);
		equal(callback.searchParams.get('iss'), ISSUER);
		return json<Tokens>(
			await tokenRequest({
				grant_type: 'authorization_code',
				code: callback.searchParams.get('code') ?? '',
				redirect_uri: REDIRECT_URI,
				code_verifier: VERIFIER,
			}),
		);
	});

	const me = await step('admin-api knows the owner', async () => {
		equal((await api('/me')).status, 401);
		const body = await json<{ sub: string; roles: string[]; mfa: boolean }>(
			await api('/me', tokens.access_token),
		);
		deepEqual([body.roles, body.mfa], [['owner'], true]);
		return body;
	});

	await step('the owner manages clients and reads the audit log', async () => {
		const client = {
			clientId: 'shop',
			name: 'Shop',
			verifyEmailUri: 'https://shop.example.test/verify',
			resetPasswordUri: 'https://shop.example.test/reset',
		};
		const path = '/realms/default/clients';
		await json(await api(path, tokens.access_token, client), 201);
		equal((await api(path, tokens.access_token, client)).status, 409);
		// SEC-API-02: the console's realm takes no sites.
		equal((await api('/realms/system/clients', tokens.access_token, client)).status, 409);
		const list = await json<{ items: { clientId: string }[]; next: null }>(
			await api(`${path}?limit=2`, tokens.access_token),
		);
		deepEqual(
			[list.items.map((item) => item.clientId), list.next],
			[['demo-rp', 'shop'], null],
		);

		interface Audit {
			readonly items: { action: string; outcome: string; ip: string | null }[];
		}
		const auditOf = async (realm: string) =>
			json<Audit>(await api(`/realms/${realm}/audit`, tokens.access_token));
		const audit = await auditOf('system');
		const { items: changes } = await auditOf('default');
		const actions = new Set(
			[...audit.items, ...changes].map((event) => `${event.action}:${event.outcome}`),
		);
		for (const expected of [
			'admin.bootstrap:success',
			'user.password_reset:success',
			'user.login:failure',
			'user.login:success',
			'user.mfa_enrolled:success',
			'client.created:success',
			'client.created:failure',
		]) {
			ok(actions.has(expected), `${expected} is missing in ${[...actions].join(', ')}`);
		}
		const logins = audit.items.filter((event) => event.action === 'user.login');
		for (const { ip } of logins) {
			ok(
				ip !== null && ip !== CADDY && ip !== '203.0.113.9',
				`address of a login: ${String(ip)}`,
			);
			match(ip, /^10\.213\.0\./);
		}
	});

	// The volume that two containers share, as a user that is not root, on a read-only file system (ADR-0025).
	await step('admin-api stores a picture, and the idp shows it to everybody', async () => {
		const { items } = await json<{ items: { id: string }[] }>(
			await api('/realms/default/users?limit=1', tokens.access_token),
		);
		const path = `/realms/default/users/${items[0]?.id ?? ''}/avatar`;
		const { avatar } = await json<{ avatar: string }>(
			await api(path, tokens.access_token, { image: PICTURE }, 'PUT'),
		);
		const address = `${ORIGIN}/realms/default/avatars/${avatar.split('/')[1] ?? ''}`;
		const shown = await fetch(address);
		equal(shown.status, 200);
		equal(shown.headers.get('content-type'), 'image/png');
		equal(shown.headers.get('cross-origin-resource-policy'), 'cross-origin');
		equal(Buffer.from(await shown.arrayBuffer()).toString('base64'), PICTURE);
		await json(await api(path, tokens.access_token, undefined, 'DELETE'));
		equal((await fetch(address)).status, 404);
	});

	await step('refreshing rotates; a stolen old token ends them all', async () => {
		const second = await json<Tokens>(await refresh(tokens.refresh_token));
		equal((await api('/me', second.access_token)).status, 200);
		equal((await refresh(tokens.refresh_token)).status, 400);
		equal((await refresh(second.refresh_token)).status, 400);
	});

	await step('signing the owner out everywhere ends the browser session', async () => {
		const before = new URL(location(await authorize()));
		equal(before.origin, new URL(REDIRECT_URI).origin);
		const path = `/realms/system/users/${me.sub}/revoke-sessions`;
		const { revoked } = await json<{ revoked: number }>(
			await api(path, tokens.access_token, {}),
		);
		ok(revoked > 0);
		match(location(await authorize()), /\/interaction\/[\w-]+$/);
	});

	await step('the link for a forgotten password of an administrator leads to Vrata', async () => {
		const asked = await fetch(`${IDP_INTERNAL}/realms/system/account/password-reset/request`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email }),
		});
		deepEqual(await json(asked), { result: 'check_inbox' });
		linkIn(await mailTo(email, /^Reset your password/), `${ISSUER}/account/reset-password`);
	});
}

const DEFAULT_REALM = `${ORIGIN}/realms/default`;

/** Waits for a mail with this subject; the worker looks for new events every 5 seconds. */
async function mailTo(address: string, subject: RegExp): Promise<string> {
	const query = new URLSearchParams({ query: `to:"${address}"` }).toString();
	for (let attempt = 0; attempt < 60; attempt += 1) {
		const { messages } = await json<{ messages: { ID: string; Subject: string }[] }>(
			await fetch(`${MAILPIT}/api/v1/search?${query}`),
		);
		const found = messages.find((message) => subject.test(message.Subject));
		if (found !== undefined) {
			const mail = await json<{ Text: string }>(
				await fetch(`${MAILPIT}/api/v1/message/${found.ID}`),
			);
			return mail.Text;
		}
		await new Promise((done) => setTimeout(done, 500));
	}
	throw new Error(`no mail with the subject ${String(subject)}`);
}

/** The one-time token of the link in a mail; it travels in the fragment. */
function linkIn(text: string, page: string): string {
	const link = new URL(/https:\S+/.exec(text)?.[0] ?? '');
	equal(`${link.origin}${link.pathname}`, page);
	return new URLSearchParams(link.hash.slice(1)).get('token') ?? '';
}

/** The backend of the demo app, whose own forms people use (ADR-0023): no page of Vrata, no cookie. */
async function site(alicePassword: string): Promise<void> {
	const email = 'erin@example.test';
	let password = randomToken();
	const demo = basic('demo-rp', clientSecret('demo_client_secret'));
	const PAGES = 'https://demo.localhost/account';
	const headless = (action: string, body: object, authorization = demo, extra = {}) =>
		fetch(`${DEFAULT_REALM}/api/v1/${action}`, {
			method: 'POST',
			headers: { authorization, 'content-type': 'application/json', ...extra },
			body: JSON.stringify({ ...body, user_ip: '203.0.113.20' }),
		});
	const token = (form: Record<string, string>) =>
		fetch(`${DEFAULT_REALM}/protocol/openid-connect/token`, {
			method: 'POST',
			headers: { authorization: demo },
			body: new URLSearchParams(form),
		});
	const signIn = async (credentials: { email: string; password: string }) => {
		const signedIn = await headless('sign-in', {
			...credentials,
			scope: 'openid email offline_access',
			code_challenge: CHALLENGE,
			code_challenge_method: 'S256',
		});
		const { authorization_code: code } = await json<{ authorization_code: string }>(signedIn);
		return json<Tokens>(
			await token({ grant_type: 'authorization_code', code, code_verifier: VERIFIER }),
		);
	};

	await step('SEC-API-02: an organization has no page of ours', async () => {
		for (const path of ['auth', 'logout', 'ext/par/request']) {
			const url = `${DEFAULT_REALM}/protocol/openid-connect/${path}`;
			equal((await browser(url)).status, 404, path);
		}
		const inside = await fetch(
			`${IDP_INTERNAL}/realms/default/account/password-reset/request`,
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ email }),
			},
		);
		equal(inside.status, 404);
	});

	await step('a site signs a user in and learns who it is', async () => {
		const tokens = await signIn({ email: 'Alice@example.test', password: alicePassword });
		const userinfo = await fetch(`${DEFAULT_REALM}/protocol/openid-connect/userinfo`, {
			headers: { authorization: `Bearer ${tokens.access_token}` },
		});
		const claims = await json<Record<string, unknown>>(userinfo);
		deepEqual([claims['email'], claims['email_verified']], ['alice@example.test', true]);
		// Not an administrator: admin-api accepts tokens of the `system` realm only.
		equal((await api('/me', tokens.access_token)).status, 401);
	});

	await step('only the site itself can use the headless API of its organization', async () => {
		const stranger = basic('console', clientSecret('console_client_secret'));
		const refused = await headless('register', { email, password }, stranger);
		deepEqual(await json(refused, 401), { error: 'invalid_client' });
		// SEC-API-07: not from a browser.
		const origin = { origin: 'https://demo.localhost' };
		equal((await headless('register', { email, password }, demo, origin)).status, 403);
	});

	await step('a site registers a user, and the link in the mail leads to the site', async () => {
		const accepted = await headless('register', { email, password });
		deepEqual(await json(accepted), { result: 'check_inbox' });
		const text = await mailTo(email, /^Confirm your e-mail address/);
		const verify = (typed: string) =>
			headless('verify-email', {
				token: linkIn(text, `${PAGES}/verify-email`),
				password: typed,
			});
		// SEC-AUTH-12: the link alone is not enough, and a wrong password does not use it up.
		equal((await verify(randomToken())).status, 401);
		deepEqual(await json(await verify(password)), { result: 'email_verified' });
		equal((await verify(password)).status, 400);
		// SEC-AUTH-03: the site learns nothing about a taken address, its owner gets a mail.
		const again = await headless('register', { email, password });
		deepEqual(await json(again), { result: 'check_inbox' });
		await mailTo(email, /^You already have an account/);
	});

	await step(
		'a forgotten password is replaced through the mail, and the owner is told',
		async () => {
			equal((await headless('password-reset/request', { email })).status, 200);
			const text = await mailTo(email, /^Reset your password/);
			password = randomToken();
			const done = await headless('password-reset/complete', {
				token: linkIn(text, `${PAGES}/reset-password`),
				password,
			});
			deepEqual(await json(done), { result: 'password_changed' });
			await mailTo(email, /^Your password .* was changed$/);
			// A sign-in in the very second of the reset is void (SEC-AUTH-07); a person is never that fast.
			await new Promise((after) => setTimeout(after, 1_100));
		},
	);

	await step('the site signs the user in, refreshes and signs out', async () => {
		const first = await signIn({ email, password });
		const next = { grant_type: 'refresh_token', refresh_token: first.refresh_token };
		const second = await json<Tokens>(await token(next));
		const revoked = await fetch(`${DEFAULT_REALM}/protocol/openid-connect/revoke`, {
			method: 'POST',
			headers: { authorization: demo },
			body: new URLSearchParams({ token: second.refresh_token }),
		});
		equal(revoked.status, 200);
		const after = { grant_type: 'refresh_token', refresh_token: second.refresh_token };
		equal((await token(after)).status, 400);
	});
}

try {
	await journey(process.argv[2] ?? '');
	jar.clear();
	await site(process.argv[3] ?? '');
} catch (error) {
	process.stderr.write(`FAIL  ${steps.at(-1) ?? 'start'}\n`);
	throw error;
}
