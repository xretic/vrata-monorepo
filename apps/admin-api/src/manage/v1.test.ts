// SPDX-License-Identifier: Apache-2.0
// B1.20: the v1 management endpoints over HTTP, with the real guard and token checks and an
// in-memory storage fake (storage itself is tested against PGlite in @vrata/db).
import { Writable } from 'node:stream';
import { ModulesContainer } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
	auditEventResponse,
	capabilitiesResponse,
	clientCreatedResponse,
	clientResponse,
	pageOf,
	realmResponse,
	userDetailsResponse,
	userResponse,
} from '@vrata/contracts/admin';
import type { AdminRole } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_ID, ISSUER, testKey } from '../auth/test-tokens.js';
import { createAdminTokenVerifier } from '../auth/token.js';
import { createAdminApiApp } from '../bootstrap.js';
import { fakeServices, REALM_ID, USER_ID } from './test-services.js';

const roles = new Map<string, readonly AdminRole[]>();
let key: Awaited<ReturnType<typeof testKey>>;
let app: NestFastifyApplication;
let fake: ReturnType<typeof fakeServices>;
let token: string;

const quiet = () =>
	createLogger({
		service: 'admin-api-test',
		level: 'fatal',
		destination: new Writable({
			write: (_c, _e, done) => {
				done();
			},
		}),
	});

beforeAll(async () => {
	key = await testKey();
	fake = fakeServices();
	const verify = createAdminTokenVerifier({
		issuer: ISSUER,
		loadKeys: () => Promise.resolve([key.publicJwk]),
	});
	({ app } = await createAdminApiApp(
		quiet(),
		{ extensions: [] },
		{
			auth: { verify, findRoles: (id) => Promise.resolve(roles.get(id) ?? []) },
			services: fake.services,
		},
	));
	token = await key.sign();
}, 30_000);

afterAll(async () => {
	await app.close();
});

function call(
	method: 'GET' | 'POST' | 'PUT',
	url: string,
	options: { body?: unknown; bearer?: string } = {},
) {
	return app
		.getHttpAdapter()
		.getInstance()
		.inject({
			method,
			url: `/v1/${url}`,
			headers: { authorization: `Bearer ${options.bearer ?? token}` },
			...(options.body === undefined ? {} : { payload: options.body as object }),
		});
}

const shop = {
	clientId: 'shop',
	name: 'Shop',
	type: 'confidential',
	redirectUris: ['https://shop.example.test/callback'],
	grantTypes: ['authorization_code', 'refresh_token'],
};

describe('every route', () => {
	it('declares a permission or is deliberately public', () => {
		const open: string[] = [];
		let guarded = 0;
		for (const module of app.get(ModulesContainer).values()) {
			for (const { metatype } of module.controllers.values()) {
				if (typeof metatype !== 'function') continue;
				const prototype = metatype.prototype as Record<string, unknown>;
				for (const name of Object.getOwnPropertyNames(prototype)) {
					const handler = prototype[name];
					if (name === 'constructor') continue;
					if (typeof handler !== 'function' || !Reflect.hasMetadata('path', handler))
						continue;
					const has = (key: string) =>
						Reflect.hasMetadata(key, handler) || Reflect.hasMetadata(key, metatype);
					// The guard itself denies a route that has it but declares no permission.
					if (has('vrata:admin-permission') && has('__guards__')) guarded += 1;
					else if (!has('vrata:public-route')) open.push(`${metatype.name}.${name}`);
				}
			}
		}
		expect(open).toEqual([]);
		expect(guarded).toBeGreaterThan(10);
	});
});

describe('GET /v1/capabilities', () => {
	it('describes the community build to any administrator', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		const response = await call('GET', 'capabilities');
		expect(capabilitiesResponse.parse(response.json())).toEqual({
			apiVersion: 'v1',
			features: ['realms', 'clients', 'users', 'audit'],
			license: { state: 'community', entitlements: [] },
			extensions: { active: [], inactive: [] },
		});
	});
});

describe('/v1/realms', () => {
	const beta = { slug: 'beta', displayName: 'Beta', registrationEnabled: true };

	it('creates a realm as the calling admin and lists it', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const created = await call('POST', 'realms', { body: beta });
		expect(created.statusCode).toBe(201);
		expect(realmResponse.parse(created.json())).toMatchObject({
			slug: 'beta',
			displayName: 'Beta',
		});
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'createRealm',
			args: [{ ...beta, locale: 'en' }],
			actor: { adminId: ADMIN_ID },
		});
		const page = await call('GET', 'realms?limit=1');
		expect(pageOf(realmResponse).parse(page.json())).toMatchObject({
			items: [{ slug: 'beta' }],
			next: null,
		});
	});

	it('answers 409 to a taken slug and 400 to a reserved one', async () => {
		roles.set(ADMIN_ID, ['owner']);
		expect((await call('POST', 'realms', { body: beta })).statusCode).toBe(409);
		for (const slug of ['system', 'SYSTEM', 'master']) {
			expect((await call('POST', 'realms', { body: { ...beta, slug } })).statusCode).toBe(
				400,
			);
		}
		expect((await call('GET', 'realms?after=Not%20a%20slug')).statusCode).toBe(400);
	});

	it('SEC-AUTH-11: viewers cannot create realms and creating needs MFA', async () => {
		const body = { ...beta, slug: 'gamma' };
		roles.set(ADMIN_ID, ['viewer']);
		expect((await call('POST', 'realms', { body })).statusCode).toBe(403);
		expect((await call('GET', 'realms')).statusCode).toBe(200);
		roles.set(ADMIN_ID, ['owner']);
		const bearer = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		expect((await call('POST', 'realms', { body, bearer })).statusCode).toBe(401);
	});
});

describe('/v1/realms/{realm}/branding', () => {
	const body = { logo: null, primaryColor: '#1f4b8f' };

	it('saves the look as the calling admin and gives it back', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const saved = await call('PUT', 'realms/acme/branding', { body });
		expect([saved.statusCode, saved.json()]).toEqual([200, body]);
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'setRealmBranding',
			args: [REALM_ID, body],
			actor: { adminId: ADMIN_ID },
		});
		expect((await call('GET', 'realms/acme/branding')).json()).toEqual(body);
		expect((await call('GET', 'realms/nobody/branding')).statusCode).toBe(404);
	});

	it.each([
		{ logo: null, primaryColor: '#1f4b8f;}*{display:none}' },
		{ logo: 'https://evil.example/logo.png', primaryColor: null },
		{ logo: null, primaryColor: null, css: 'body{}' },
		{ primaryColor: null },
	])('SEC-WEB-04: refuses %j', async (bad) => {
		roles.set(ADMIN_ID, ['admin']);
		const before = fake.calls.length;
		expect((await call('PUT', 'realms/acme/branding', { body: bad })).statusCode).toBe(400);
		expect(fake.calls).toHaveLength(before);
	});

	it('SEC-AUTH-11: viewers cannot change it', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		expect((await call('PUT', 'realms/acme/branding', { body })).statusCode).toBe(403);
		expect((await call('GET', 'realms/acme/branding')).statusCode).toBe(200);
	});
});

describe('/v1/realms/{realm}/clients', () => {
	it('creates a confidential client and shows its secret exactly once', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const created = await call('POST', 'realms/acme/clients', { body: shop });
		expect(created.statusCode).toBe(201);
		const body = clientCreatedResponse.parse(created.json());
		expect(body).toMatchObject({
			client: { clientId: 'shop', type: 'confidential' },
			clientSecret: 'secret-1',
		});
		const call0 = fake.calls.find((c) => c.method === 'createClient');
		expect(call0?.args[0]).toBe(REALM_ID);
		expect(call0?.actor).toMatchObject({ adminId: ADMIN_ID });
		expect(call0?.actor?.requestId).toEqual(expect.any(String) as unknown);

		const list = await call('GET', 'realms/acme/clients');
		expect(pageOf(clientResponse).parse(list.json())).toMatchObject({
			items: [{ clientId: 'shop' }],
			next: null,
		});
		const one = await call('GET', 'realms/acme/clients/shop');
		expect(clientResponse.parse(one.json())).toMatchObject({ name: 'Shop' });
		for (const response of [list, one]) expect(response.body).not.toContain('secret-');
	});

	it('refuses the client_credentials grant, which the idp does not offer', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const body = { ...shop, clientId: 'machine', grantTypes: ['client_credentials'] };
		expect((await call('POST', 'realms/acme/clients', { body })).statusCode).toBe(400);
		const spec = {
			name: body.name,
			redirectUris: body.redirectUris,
			grantTypes: body.grantTypes,
		};
		expect((await call('PUT', 'realms/acme/clients/shop', { body: spec })).statusCode).toBe(
			400,
		);
		expect(fake.calls.some((c) => JSON.stringify(c.args).includes('client_credentials'))).toBe(
			false,
		);
	});

	it('creates public clients without a secret and refuses a taken id with 409', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const spa = {
			...shop,
			clientId: 'spa',
			type: 'public',
			grantTypes: ['authorization_code'],
		};
		const created = await call('POST', 'realms/acme/clients', { body: spa });
		expect(created.json()).not.toHaveProperty('clientSecret');
		const taken = await call('POST', 'realms/acme/clients', { body: shop });
		expect(taken.statusCode).toBe(409);
		expect(taken.json()).toEqual({ error: 'conflict' });
	});

	it('pages with a cursor only when another item follows', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		const list = async (limit: number) =>
			(await call('GET', `realms/acme/clients?limit=${String(limit)}`)).json<{
				items: { clientId: string }[];
				next: string | null;
			}>();
		const all = await list(100);
		expect(all.items.length).toBeGreaterThan(1);
		// A page that is exactly full and the last one: no cursor to an empty page.
		expect((await list(all.items.length)).next).toBeNull();
		const first = await list(1);
		expect(first.items).toHaveLength(1);
		expect(first.next).toBe('shop');
		expect((await call('GET', 'realms/acme/clients?limit=0')).statusCode).toBe(400);
	});

	it.each([
		['an http redirect URI', { ...shop, redirectUris: ['http://shop.example.test/cb'] }],
		['a wildcard redirect URI', { ...shop, redirectUris: ['https://*.example.test/cb'] }],
		['raw oidc metadata', { ...shop, token_endpoint_auth_method: 'none' }],
		['a chosen secret', { ...shop, clientSecret: 'mine' }],
		['no body', undefined],
	])('SEC-PROT-03: refuses %s with 400', async (_name, body) => {
		roles.set(ADMIN_ID, ['owner']);
		const response = await call('POST', 'realms/acme/clients', { body: body ?? '' });
		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: 'invalid_request' });
	});

	it('updates a client and rotates the secret of confidential ones only', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const update = {
			name: 'Shop 2',
			redirectUris: shop.redirectUris,
			grantTypes: ['authorization_code'],
		};
		const updated = await call('PUT', 'realms/acme/clients/shop', { body: update });
		expect(clientResponse.parse(updated.json())).toMatchObject({
			name: 'Shop 2',
			postLogoutRedirectUris: [],
		});
		expect((await call('PUT', 'realms/acme/clients/nope', { body: update })).statusCode).toBe(
			404,
		);
		expect(
			(await call('PUT', 'realms/acme/clients/shop', { body: { ...update, type: 'public' } }))
				.statusCode,
		).toBe(400);

		const rotated = await call('POST', 'realms/acme/clients/shop/secret');
		expect(rotated.statusCode).toBe(201);
		expect(rotated.json()).toEqual({
			clientSecret: expect.stringMatching(/^secret-\d+$/) as unknown,
		});
		expect((await call('POST', 'realms/acme/clients/spa/secret')).statusCode).toBe(409);
		expect((await call('POST', 'realms/acme/clients/nope/secret')).statusCode).toBe(404);
	});

	/** A confidential and a public client of their own, so that each test also runs alone. */
	async function newClients(name: string) {
		const [site, open] = [`${name}-site`, `${name}-spa`];
		const grantTypes = ['authorization_code'];
		for (const body of [
			{ ...shop, clientId: site },
			{ ...shop, clientId: open, type: 'public', grantTypes },
		])
			expect((await call('POST', 'realms/acme/clients', { body })).statusCode).toBe(201);
		return { site, open };
	}

	it('SEC-API-02: turns the headless API on for confidential clients only', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const { site, open } = await newClients('api');
		const put = (clientId: string, body: unknown, bearer = token) =>
			call('PUT', `realms/acme/clients/${clientId}/headless`, { body, bearer });
		expect(
			clientResponse.parse((await call('GET', `realms/acme/clients/${site}`)).json()),
		).toMatchObject({ headless: false });
		const enabled = await put(site, { enabled: true });
		expect(enabled.statusCode).toBe(200);
		expect(clientResponse.parse(enabled.json())).toMatchObject({ headless: true });
		expect((await put(open, { enabled: true })).statusCode).toBe(409);
		expect((await put('nope', { enabled: true })).statusCode).toBe(404);
		expect((await put(site, {})).statusCode).toBe(400);
		expect((await put(site, { enabled: 'yes' })).statusCode).toBe(400);
		// There is one way to turn it on: not when creating or saving a client.
		const created = { ...shop, clientId: 'shop-2', headless: true };
		expect((await call('POST', 'realms/acme/clients', { body: created })).statusCode).toBe(400);

		const noMfa = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		expect((await put(site, { enabled: true }, noMfa)).statusCode).toBe(401);
		roles.set(ADMIN_ID, ['viewer']);
		expect((await put(site, { enabled: true })).statusCode).toBe(403);
	});

	it('SEC-API-06: sets the pages for links in e-mails, for confidential clients only', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const { site, open } = await newClients('links');
		const put = (clientId: string, body: unknown, bearer = token) =>
			call('PUT', `realms/acme/clients/${clientId}/email-links`, { body, bearer });
		const pages = {
			verifyEmailUri: 'https://shop.example.test/verify',
			resetPasswordUri: 'https://shop.example.test/reset',
		};
		const set = await put(site, pages);
		expect(set.statusCode).toBe(200);
		expect(clientResponse.parse(set.json())).toMatchObject(pages);
		expect((await put(open, pages)).statusCode).toBe(409);
		expect((await put('nope', pages)).statusCode).toBe(404);
		for (const wrong of [
			{},
			{ verifyEmailUri: null },
			{ ...pages, resetPasswordUri: 'http://shop.example.test/reset' },
			{ ...pages, resetPasswordUri: 'https://shop.example.test/reset#x' },
		])
			expect((await put(site, wrong)).statusCode).toBe(400);
		// Not when saving a client either.
		const { clientId, type, firstParty, ...spec } = shop as Record<string, unknown>;
		expect([clientId, type, firstParty]).toHaveLength(3);
		const saved = { ...spec, ...pages };
		expect((await call('PUT', `realms/acme/clients/${site}`, { body: saved })).statusCode).toBe(
			400,
		);
		expect(
			(await put(site, { verifyEmailUri: null, resetPasswordUri: null })).json(),
		).toMatchObject({
			verifyEmailUri: null,
			resetPasswordUri: null,
		});

		const noMfa = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		expect((await put(site, pages, noMfa)).statusCode).toBe(401);
		roles.set(ADMIN_ID, ['viewer']);
		expect((await put(site, pages)).statusCode).toBe(403);
	});

	it('answers 404 for unknown realms and clients, 400 for malformed ids', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		expect((await call('GET', 'realms/nowhere/clients')).statusCode).toBe(404);
		expect((await call('GET', 'realms/Bad_Slug/clients')).statusCode).toBe(400);
		expect((await call('GET', 'realms/acme/clients/nope')).statusCode).toBe(404);
		expect((await call('GET', 'realms/acme/clients/a%20b')).statusCode).toBe(400);
	});

	it('SEC-AUTH-11: viewers cannot write and writes need MFA', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		expect(
			(await call('POST', 'realms/acme/clients', { body: { ...shop, clientId: 'x-1' } }))
				.statusCode,
		).toBe(403);
		roles.set(ADMIN_ID, ['owner']);
		const noMfa = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		expect(
			(await call('POST', 'realms/acme/clients/shop/secret', { bearer: noMfa })).statusCode,
		).toBe(401);
		expect((await call('GET', 'realms/acme/clients', { bearer: noMfa })).statusCode).toBe(200);
	});
});

describe('/v1/realms/{realm}/users', () => {
	it('searches and reads users', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		const page = await call('GET', 'realms/acme/users?email=ann&limit=1');
		expect(pageOf(userResponse).parse(page.json())).toMatchObject({
			items: [{ id: USER_ID }],
			next: null,
		});
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'searchUsers',
			// One more than asked for, to know whether another page follows.
			args: [REALM_ID, { email: 'ann', limit: 2 }],
		});
		const one = await call('GET', `realms/acme/users/${USER_ID}`);
		expect(userDetailsResponse.parse(one.json())).toMatchObject({
			hasPassword: true,
			mfa: false,
		});
		expect(
			(await call('GET', 'realms/acme/users/0190a1b2-0000-7000-8000-00000000ffff'))
				.statusCode,
		).toBe(404);
		expect((await call('GET', 'realms/acme/users/not-a-uuid')).statusCode).toBe(400);
		expect((await call('GET', 'realms/acme/users?after=x')).statusCode).toBe(400);
	});

	it('disables, enables and signs users out, as the calling admin', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const disabled = await call('POST', `realms/acme/users/${USER_ID}/disable`);
		expect(disabled.statusCode).toBe(200);
		expect(disabled.json()).toEqual({ revoked: 3 });
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'setUserStatus',
			args: [REALM_ID, USER_ID, 'disabled'],
			actor: { adminId: ADMIN_ID },
		});
		expect((await call('POST', `realms/acme/users/${USER_ID}/enable`)).json()).toEqual({
			revoked: 0,
		});
		expect((await call('POST', `realms/acme/users/${USER_ID}/revoke-sessions`)).json()).toEqual(
			{
				revoked: 2,
			},
		);
		const missing = '0190a1b2-0000-7000-8000-00000000ffff';
		for (const action of ['disable', 'enable', 'revoke-sessions']) {
			expect((await call('POST', `realms/acme/users/${missing}/${action}`)).statusCode).toBe(
				404,
			);
		}
	});
});

describe('A20: the system realm belongs to owners', () => {
	it('lets an admin change other realms, but only an owner the system realm', async () => {
		const writes = [
			['POST', 'realms/system/clients', { body: { ...shop, clientId: 'evil' } }],
			['PUT', 'realms/system/clients/console', { body: { name: 'Console' } }],
			['POST', 'realms/system/clients/console/secret', {}],
			['PUT', 'realms/system/clients/console/headless', { body: { enabled: true } }],
			['PUT', 'realms/system/clients/console/email-links', { body: {} }],
			['POST', `realms/system/users/${USER_ID}/disable`, {}],
			['POST', `realms/SYSTEM/users/${USER_ID}/enable`, {}],
			['POST', `realms/system/users/${USER_ID}/revoke-sessions`, {}],
		] as const;
		roles.set(ADMIN_ID, ['admin']);
		for (const [method, path, options] of writes) {
			expect({ path, status: (await call(method, path, options)).statusCode }).toEqual({
				path,
				status: 403,
			});
		}
		// Reads stay open to every administrator; the fake knows no `system` realm, hence 404.
		expect((await call('GET', 'realms/system/clients')).statusCode).toBe(404);
		roles.set(ADMIN_ID, ['owner']);
		for (const [method, path, options] of writes) {
			expect((await call(method, path, options)).statusCode).not.toBe(403);
		}
	});

	it('refuses disabling yourself with 409', async () => {
		roles.set(ADMIN_ID, ['owner']);
		for (const id of [ADMIN_ID, ADMIN_ID.toUpperCase()]) {
			expect((await call('POST', `realms/acme/users/${id}/disable`)).statusCode).toBe(409);
		}
	});
});

describe('/v1/realms/{realm}/audit', () => {
	it('queries newest first with filters and a cursor', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		const response = await call(
			'GET',
			'realms/acme/audit?limit=1&before=42&action=client.created&targetType=client&targetId=shop&actorId=a',
		);
		expect(pageOf(auditEventResponse).parse(response.json())).toMatchObject({
			items: [{ id: '7' }],
			next: '7',
		});
		expect(fake.calls.at(-1)).toEqual({
			method: 'queryAudit',
			args: [
				REALM_ID,
				{
					limit: 2,
					before: 42n,
					action: 'client.created',
					targetType: 'client',
					targetId: 'shop',
					actorId: 'a',
				},
			],
		});
		await call('GET', 'realms/acme/audit');
		expect(fake.calls.at(-1)).toEqual({
			method: 'queryAudit',
			args: [REALM_ID, { limit: 51 }],
		});
		expect((await call('GET', 'realms/acme/audit?before=abc')).statusCode).toBe(400);
		expect((await call('GET', 'realms/acme/audit?unknown=1')).statusCode).toBe(400);
	});
});
