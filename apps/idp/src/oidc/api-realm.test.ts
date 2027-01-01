// SPDX-License-Identifier: Apache-2.0
// ADR-0023: users of a site never see a page of Vrata. What is left of the public listener for the realm of an
// organization, next to the realm of the administrators, which has everything.

import { Writable } from 'node:stream';
import { randomToken } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import type { InteractionServices } from '../interaction/services.js';
import { createProviderRegistry } from './registry.js';
import { PUBLIC_AUTH_URL, REDIRECT_URI, testRealmProvider } from './test-support.js';

const SECRET = randomToken();
let apps: IdpApps;

/** No request in this file may get as far as these. */
const services = new Proxy({} as InteractionServices, {
	get: (_target, name) => {
		throw new Error(`a page of a site used ${String(name)}`);
	},
});

beforeAll(async () => {
	const shop = { client_id: 'shop', client_secret: SECRET, client_name: 'Shop' };
	const [acme, system] = await Promise.all([
		testRealmProvider('acme', undefined, undefined, undefined, { shop }, false),
		testRealmProvider('system'),
	]);
	const providers = new Map([
		['acme', acme],
		['system', system],
	]);
	apps = await createIdpApps(
		{ trustedProxyCidrs: [] },
		createLogger({
			service: 'idp-test',
			level: 'fatal',
			destination: new Writable({
				write: (_chunk, _encoding, done) => {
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
			interaction: services,
		},
	);
}, 60_000);

afterAll(async () => {
	await apps.close();
});

const OIDC = 'protocol/openid-connect';
const query = new URLSearchParams({
	client_id: 'shop',
	redirect_uri: `${PUBLIC_AUTH_URL}/realms/acme`,
	response_type: 'code',
	scope: 'openid',
	code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
	code_challenge_method: 'S256',
}).toString();

describe('SEC-API-02: the realm of a site has no page', () => {
	it.each([
		`${OIDC}/auth`,
		`${OIDC}/auth/`,
		`${OIDC}/AUTH`,
		`${OIDC}/%61uth`,
		`${OIDC}/auth/0123456789`,
		`${OIDC}/logout`,
		`${OIDC}/logout/confirm`,
		`${OIDC}/logout/success`,
		`${OIDC}/ext/par/request`,
		`${OIDC}/token/../auth`,
		`${OIDC}/token/`,
		'interaction/0123456789',
		'branding',
	])('%s is not there, whatever the method', async (path) => {
		for (const method of ['GET', 'POST', 'OPTIONS'] as const) {
			const response = await apps.publicApp.inject({
				method,
				url: `/realms/acme/${path}?${query}`,
				headers: { origin: PUBLIC_AUTH_URL },
			});
			expect(response.statusCode, method).toBe(404);
			expect(response.json(), method).toEqual({ error: 'not_found' });
			expect(response.headers, method).not.toHaveProperty('set-cookie');
			expect(response.headers, method).not.toHaveProperty('location');
		}
	});

	it('the realm of the administrators still has them', async () => {
		const at = (path: string) =>
			apps.publicApp.inject({ method: 'GET', url: `/realms/system/${OIDC}/${path}` });
		const parameters = new URLSearchParams(query);
		parameters.set('client_id', 'web');
		parameters.set('redirect_uri', REDIRECT_URI);
		expect((await at(`auth?${parameters.toString()}`)).headers.location).toMatch(
			/^\/realms\/system\/interaction\//,
		);
		expect((await at('logout')).statusCode).toBe(303);
	});

	it.each(['password', 'totp', 'totp/enroll', 'register'])(
		'the step %s of the sign-in pages is not there',
		async (step) => {
			const send = (realm: string) =>
				apps.publicApp.inject({
					method: 'POST',
					url: `/realms/${realm}/interaction/0123456789/api/${step}`,
					headers: { origin: PUBLIC_AUTH_URL, 'content-type': 'application/json' },
					payload: JSON.stringify(
						step.startsWith('totp')
							? step === 'totp'
								? { code: '123456' }
								: {}
							: { email: 'ada@example.test', password: randomToken() },
					),
				});
			const site = await send('acme');
			expect([site.statusCode, site.json()]).toEqual([404, { error: 'not_found' }]);
			const nowhere = await send('nobody');
			expect(site.body).toBe(nowhere.body);
			// The request was a good one: the administrators' page only misses its cookie.
			expect((await send('system')).json()).toEqual({ error: 'interaction_expired' });
		},
	);

	it('nor are the account pages behind the internal listener', async () => {
		const token = randomToken();
		const password = randomToken();
		for (const [path, body] of [
			['verify-email', { token, password }],
			['password-reset/request', { email: 'ada@example.test' }],
			['password-reset/complete', { token, password }],
		] as const) {
			const response = await apps.internalApp.inject({
				method: 'POST',
				url: `/realms/acme/account/${path}`,
				headers: { 'content-type': 'application/json' },
				payload: JSON.stringify(body),
			});
			expect([path, response.statusCode, response.json()]).toEqual([
				path,
				404,
				{ error: 'not_found' },
			]);
		}
		const details = await apps.internalApp.inject({
			method: 'GET',
			url: '/realms/acme/interaction/0123456789',
		});
		expect(details.statusCode).toBe(404);
	});
});

describe('what a site does have', () => {
	const discovery = async (realm: string) =>
		(
			await apps.publicApp.inject({
				method: 'GET',
				url: `/realms/${realm}/.well-known/openid-configuration`,
			})
		).json<Record<string, unknown>>();

	it('SEC-API-02: discovery names exactly the endpoints that answer', async () => {
		const endpoints = (document: Record<string, unknown>) =>
			Object.keys(document)
				.filter((name) => name.endsWith('_endpoint') || name.endsWith('_uri'))
				.sort();
		const site = await discovery('acme');
		expect(site['issuer']).toBe(`${PUBLIC_AUTH_URL}/realms/acme`);
		expect(endpoints(site)).toEqual([
			'introspection_endpoint',
			'jwks_uri',
			'revocation_endpoint',
			'token_endpoint',
			'userinfo_endpoint',
		]);
		expect(endpoints(await discovery('system'))).toEqual(
			expect.arrayContaining(['authorization_endpoint', 'end_session_endpoint']),
		);
	});

	it('SEC-API-07: the token endpoint knows its client by the secret, and serves no browser', async () => {
		const send = (secret: string, headers = {}) =>
			apps.publicApp.inject({
				method: 'POST',
				url: `/realms/acme/${OIDC}/token`,
				headers: {
					authorization: `Basic ${Buffer.from(`shop:${secret}`).toString('base64')}`,
					'content-type': 'application/x-www-form-urlencoded',
					...headers,
				},
				payload: 'grant_type=refresh_token&refresh_token=unknown',
			});
		expect((await send(SECRET)).json()).toMatchObject({ error: 'invalid_grant' });
		const browser = await send(SECRET, { origin: 'https://shop.example.test' });
		expect([browser.statusCode, browser.json()]).toEqual([403, { error: 'forbidden' }]);
		expect((await send('wrong')).json()).toMatchObject({ error: 'invalid_client' });
	});

	it.each([
		[`${OIDC}/token`, 'POST'],
		[`${OIDC}/revoke`, 'POST'],
		[`${OIDC}/token/introspect`, 'POST'],
		[`${OIDC}/userinfo`, 'GET'],
		[`${OIDC}/userinfo`, 'POST'],
		[`${OIDC}/certs`, 'GET'],
		['.well-known/openid-configuration', 'GET'],
		['.well-known/oauth-authorization-server', 'GET'],
	] as const)('SEC-API-07: no page of any site may call %s with %s', async (path, method) => {
		const cors = (headers: object) =>
			Object.keys(headers).filter((name) => name.startsWith('access-control-'));
		for (const realm of ['acme', 'system']) {
			const url = `/realms/${realm}/${path}`;
			const answers = [];
			// A preflight, a client that exists and one that does not: nothing tells them apart.
			const preflight = await apps.publicApp.inject({
				method: 'OPTIONS',
				url,
				headers: {
					origin: 'https://evil.example',
					'access-control-request-method': method,
					'access-control-request-headers': 'authorization',
				},
			});
			expect([preflight.statusCode, cors(preflight.headers)]).toEqual([404, []]);
			for (const clientId of ['shop', 'nobody']) {
				const response = await apps.publicApp.inject({
					method,
					url,
					headers: {
						origin: 'https://evil.example',
						...(method === 'POST'
							? { 'content-type': 'application/x-www-form-urlencoded' }
							: {}),
					},
					...(method === 'POST' ? { payload: `client_id=${clientId}` } : {}),
				});
				expect(cors(response.headers)).toEqual([]);
				answers.push([response.statusCode, response.json<unknown>()]);
			}
			expect(answers).toEqual([
				[403, { error: 'forbidden' }],
				[403, { error: 'forbidden' }],
			]);
			// The server of a site sends no `Origin`, and its answer opens nothing to browsers either.
			const server = await apps.publicApp.inject({ method, url });
			expect(server.statusCode).not.toBe(403);
			expect(cors(server.headers)).toEqual([]);
		}
	});

	it('SEC-API-02: no client gets tokens without a user', async () => {
		const response = await apps.publicApp.inject({
			method: 'POST',
			url: `/realms/acme/${OIDC}/token`,
			headers: {
				authorization: `Basic ${Buffer.from(`shop:${SECRET}`).toString('base64')}`,
				'content-type': 'application/x-www-form-urlencoded',
			},
			payload: 'grant_type=client_credentials',
		});
		expect(response.statusCode).toBe(400);
		expect(response.json()).not.toHaveProperty('access_token');
	});
});
