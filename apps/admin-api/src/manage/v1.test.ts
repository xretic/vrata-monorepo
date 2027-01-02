// SPDX-License-Identifier: Apache-2.0
// B1.20: the v1 management endpoints over HTTP, with the real guard and token checks and an
// in-memory storage fake (storage itself is tested against PGlite in @vrata/db).
import { Writable } from 'node:stream';
import { ModulesContainer } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
	auditEventResponse,
	avatarResponse,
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
import { AVATAR_NAME, fakeServices, REALM_ID, USER_ID } from './test-services.js';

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
			auth: {
				verify,
				findAccess: (id) =>
					Promise.resolve({ roles: roles.get(id) ?? [], emailVerified: true }),
				openRegistration: false,
			},
			services: fake.services,
		},
	));
	token = await key.sign();
}, 30_000);

afterAll(async () => {
	await app.close();
});

function call(
	method: 'GET' | 'POST' | 'PUT' | 'DELETE',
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
	verifyEmailUri: 'https://shop.example.test/verify',
	resetPasswordUri: 'https://shop.example.test/reset',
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
			features: ['realms', 'clients', 'users', 'audit', 'members'],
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
			roles: [{ name: 'Owner' }],
		});
		expect(fake.calls.at(-2)).toMatchObject({
			method: 'createRealm',
			args: [{ ...beta, locale: 'en' }, undefined],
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

describe('/v1/realms/{realm}/clients', () => {
	it('creates a client and shows its secret exactly once', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const created = await call('POST', 'realms/acme/clients', { body: shop });
		expect(created.statusCode).toBe(201);
		const body = clientCreatedResponse.parse(created.json());
		expect(body).toMatchObject({ client: shop, clientSecret: 'secret-1' });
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

	it('refuses a taken id with 409', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const body = { ...shop, clientId: 'taken' };
		expect((await call('POST', 'realms/acme/clients', { body })).statusCode).toBe(201);
		const taken = await call('POST', 'realms/acme/clients', { body });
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
		['an http page', { ...shop, verifyEmailUri: 'http://shop.example.test/verify' }],
		['a page with a fragment', { ...shop, resetPasswordUri: 'https://shop.example.test/#x' }],
		['a client without its pages', { clientId: 'shop', name: 'Shop' }],
		['a client without a secret', { ...shop, type: 'public' }],
		['a redirect address', { ...shop, redirectUris: ['https://shop.example.test/cb'] }],
		['a first-party client', { ...shop, firstParty: true }],
		['raw oidc metadata', { ...shop, token_endpoint_auth_method: 'none' }],
		['a chosen secret', { ...shop, clientSecret: 'mine' }],
		['no body', undefined],
	])('SEC-API-02, SEC-API-06: refuses %s with 400', async (_name, body) => {
		roles.set(ADMIN_ID, ['owner']);
		const response = await call('POST', 'realms/acme/clients', { body: body ?? '' });
		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: 'invalid_request' });
	});

	it('SEC-API-06: changes name and pages, and rotates the secret', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const { clientId, ...spec } = { ...shop, clientId: 'changing' };
		await call('POST', 'realms/acme/clients', { body: { ...spec, clientId } });
		const update = { ...spec, name: 'Shop 2', verifyEmailUri: 'https://new.example.test/v' };
		const updated = await call('PUT', `realms/acme/clients/${clientId}`, { body: update });
		expect(updated.statusCode).toBe(200);
		expect(clientResponse.parse(updated.json())).toMatchObject({ clientId, ...update });
		expect((await call('PUT', 'realms/acme/clients/nope', { body: update })).statusCode).toBe(
			404,
		);
		// What is left out stays as it is, and nothing else can be sent.
		const renamed = await call('PUT', `realms/acme/clients/${clientId}`, {
			body: { name: 'Shop 3' },
		});
		expect(renamed.json()).toMatchObject({ ...update, name: 'Shop 3' });
		for (const wrong of [
			{ ...update, resetPasswordUri: null },
			{ ...update, resetPasswordUri: 'http://shop.example.test/reset' },
			{ ...update, clientId: 'other' },
			{ ...update, headless: true },
		])
			expect(
				(await call('PUT', `realms/acme/clients/${clientId}`, { body: wrong })).statusCode,
			).toBe(400);

		const rotated = await call('POST', `realms/acme/clients/${clientId}/secret`);
		expect(rotated.statusCode).toBe(201);
		expect(rotated.json()).toEqual({
			clientSecret: expect.stringMatching(/^secret-\d+$/) as unknown,
		});
		expect((await call('POST', 'realms/acme/clients/nope/secret')).statusCode).toBe(404);

		const noMfa = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		const url = `realms/acme/clients/${clientId}`;
		expect((await call('PUT', url, { body: update, bearer: noMfa })).statusCode).toBe(401);
		roles.set(ADMIN_ID, ['viewer']);
		expect((await call('PUT', url, { body: update })).statusCode).toBe(403);
	});

	it('SEC-API-02: answers 409 to every change in the system realm, even for an owner', async () => {
		roles.set(ADMIN_ID, ['owner']);
		const { clientId, ...spec } = shop;
		const statuses = await Promise.all([
			call('POST', 'realms/system/clients', { body: shop }),
			call('PUT', `realms/system/clients/${clientId}`, { body: spec }),
			call('POST', `realms/system/clients/${clientId}/secret`),
		]);
		expect(statuses.map((response) => response.statusCode)).toEqual([409, 409, 409]);
	});

	it.each(['headless', 'email-links'])('has no route /%s any more', async (route) => {
		roles.set(ADMIN_ID, ['owner']);
		const body = { enabled: true };
		expect((await call('PUT', `realms/acme/clients/shop/${route}`, { body })).statusCode).toBe(
			404,
		);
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
		// Reads stay open to every administrator.
		expect((await call('GET', 'realms/system/clients')).statusCode).toBe(200);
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

describe('pictures (ADR-0025)', () => {
	const body = { image: Buffer.from('a picture').toString('base64') };
	const owners = [
		['realms/acme/avatar', { type: 'realm' }, 'acme'],
		[`realms/acme/users/${USER_ID}/avatar`, { type: 'user', id: USER_ID }, 'acme'],
		['realms/acme/clients/pictured/avatar', { type: 'client', id: 'pictured' }, 'acme'],
		['me/avatar', { type: 'user', id: ADMIN_ID }, 'system'],
	] as const;

	beforeAll(async () => {
		roles.set(ADMIN_ID, ['admin']);
		await call('POST', 'realms/acme/clients', { body: { ...shop, clientId: 'pictured' } });
	});

	it.each(owners)('sets and removes the one at %s', async (url, owner, realm) => {
		const set = await call('PUT', url, { body });
		expect(avatarResponse.parse(set.json())).toEqual({ avatar: `${realm}/${AVATAR_NAME}` });
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'changeAvatar',
			args: [expect.any(String), owner, new Uint8Array(Buffer.from('a picture'))],
			actor: { adminId: ADMIN_ID },
		});
		const removed = await call('DELETE', url);
		expect(removed.json()).toEqual({ avatar: null });
		expect(fake.calls.at(-1)?.args[2]).toBeNull();
	});

	it('SEC-FILE-01: refuses what is no picture, no base64 or too big', async () => {
		for (const image of ['AA==', 'not base64!', '', 'A'.repeat(60_004)])
			expect((await call('PUT', 'realms/acme/avatar', { body: { image } })).statusCode).toBe(
				400,
			);
	});

	it('needs the right to write, and a second factor also for the own one', async () => {
		roles.set(ADMIN_ID, ['viewer']);
		for (const [url] of owners.slice(0, 3))
			expect((await call('PUT', url, { body })).statusCode).toBe(403);
		const noMfa = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		expect((await call('PUT', 'me/avatar', { body, bearer: noMfa })).statusCode).toBe(401);
		roles.set(ADMIN_ID, ['admin']);
	});

	it('SEC-API-02: leaves the application of the console alone', async () => {
		roles.set(ADMIN_ID, ['owner']);
		expect(
			(await call('PUT', 'realms/system/clients/console/avatar', { body })).statusCode,
		).toBe(409);
	});

	it('SEC-FILE-03: shows one to people who are signed in, by its random name only', async () => {
		roles.set(ADMIN_ID, []);
		const shown = await call('GET', `avatars/system/${AVATAR_NAME}`);
		expect(shown.rawPayload).toEqual(Buffer.from([1, 2, 3]));
		expect(shown.headers).toMatchObject({
			'content-type': 'image/webp',
			'cache-control': 'private, max-age=86400, immutable',
		});
		const other = await call('GET', `avatars/system/${'b'.repeat(43)}.webp`);
		expect(other.statusCode).toBe(404);
		expect(other.headers['cache-control']).toBe('no-store');
		expect(
			(await call('GET', `avatars/system/${AVATAR_NAME}`, { bearer: 'x' })).statusCode,
		).toBe(401);
	});
});
