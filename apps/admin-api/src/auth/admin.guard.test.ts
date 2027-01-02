// SPDX-License-Identifier: Apache-2.0
// B1.19 acceptance: wrong realm, wrong audience, expired, no-MFA write → 401/403.
import { Writable } from 'node:stream';
import { Controller, Get, Module, Post, UseGuards } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { AdminRole } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { createServiceApp } from '@vrata/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminApiApp } from '../bootstrap.js';
import { ADMIN_SERVICES } from '../manage/http.js';
import { fakeServices } from '../manage/test-services.js';
import { MeController } from '../me/me.controller.js';
import { ADMIN_AUTH, AdminGuard, AdminRoute, type AdminAuthDeps } from './admin.guard.js';
import { ADMIN_ID, ISSUER, testKey } from './test-tokens.js';
import { createAdminTokenVerifier } from './token.js';

@Controller('things')
class ThingsController {
	@Get()
	@AdminRoute('read')
	list() {
		return { things: [] };
	}

	@Post()
	@AdminRoute('manage_applications')
	create() {
		return { created: true };
	}

	/** Declared read by mistake but changes state: the method still demands MFA. */
	@Post('mislabelled')
	@AdminRoute('read')
	mislabelled() {
		return { created: true };
	}

	@Post('admins')
	@AdminRoute('manage_admins')
	manage() {
		return { managed: true };
	}

	/** Guarded without a declared permission: denied. */
	@Get('undeclared')
	@UseGuards(AdminGuard)
	undeclared() {
		return { leaked: true };
	}
}

const roles = new Map<string, readonly AdminRole[]>();
let key: Awaited<ReturnType<typeof testKey>>;
let auth: AdminAuthDeps;
let app: NestFastifyApplication;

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
	auth = {
		verify: createAdminTokenVerifier({
			issuer: ISSUER,
			loadKeys: () => Promise.resolve([key.publicJwk]),
		}),
		findAccess: (userId) =>
			Promise.resolve({ roles: roles.get(userId) ?? [], emailVerified: true }),
		openRegistration: false,
	};
	@Module({
		controllers: [ThingsController, MeController],
		providers: [
			AdminGuard,
			{ provide: ADMIN_AUTH, useValue: auth },
			{ provide: ADMIN_SERVICES, useValue: fakeServices().services },
		],
	})
	class TestModule {}
	app = await createServiceApp(TestModule, { trustedProxyCidrs: [], routePrefix: 'v1' }, quiet());
}, 30_000);

afterAll(async () => {
	await app.close();
});

function call(method: 'GET' | 'POST', path: string, token?: string) {
	return app
		.getHttpAdapter()
		.getInstance()
		.inject({
			method,
			url: `/v1/${path}`,
			headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
		});
}

describe('SEC-SESS-04: admin-api authentication', () => {
	it('lets an admin with MFA read and write', async () => {
		roles.set(ADMIN_ID, ['admin']);
		const token = await key.sign();
		expect((await call('GET', 'things', token)).json()).toEqual({ things: [] });
		expect((await call('POST', 'things', token)).json()).toEqual({ created: true });
	});

	it('answers 401 with a Bearer challenge without a usable token', async () => {
		for (const authorization of [undefined, 'Basic abc', 'Bearer', 'Bearer a b']) {
			const response = await app
				.getHttpAdapter()
				.getInstance()
				.inject({
					method: 'GET',
					url: '/v1/things',
					headers: authorization === undefined ? {} : { authorization },
				});
			expect(response.statusCode).toBe(401);
			expect(response.json()).toEqual({ error: 'unauthorized' });
			expect(response.headers['www-authenticate']).toBe('Bearer realm="vrata-admin-api"');
		}
	});

	it.each([
		['another realm', { iss: 'https://auth.example.test/realms/acme' }],
		['another audience', { aud: 'account' }],
		['an expired token', { exp: Math.floor(Date.now() / 1000) - 60 }],
	])('refuses %s with 401 invalid_token', async (_name, claims) => {
		roles.set(ADMIN_ID, ['owner']);
		const response = await call('GET', 'things', await key.sign(claims));
		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: 'unauthorized' });
		expect(response.headers['www-authenticate']).toBe(
			'Bearer realm="vrata-admin-api", error="invalid_token"',
		);
	});

	it('refuses a token a client got for itself (sub = client_id)', async () => {
		roles.set(ADMIN_ID, ['owner']);
		const response = await call('GET', 'things', await key.sign({ client_id: ADMIN_ID }));
		expect(response.statusCode).toBe(401);
	});

	it('refuses a token without the admin scope with 403 insufficient_scope', async () => {
		roles.set(ADMIN_ID, ['owner']);
		const response = await call('GET', 'things', await key.sign({ scope: 'openid' }));
		expect(response.statusCode).toBe(403);
		expect(response.json()).toEqual({ error: 'forbidden' });
		expect(response.headers['www-authenticate']).toContain('error="insufficient_scope"');
	});

	it('SEC-AUTH-11: without MFA reads work, writes get a step-up challenge (RFC 9470)', async () => {
		roles.set(ADMIN_ID, ['owner']);
		const token = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		expect((await call('GET', 'things', token)).statusCode).toBe(200);
		for (const path of ['things', 'things/mislabelled', 'things/admins']) {
			const response = await call('POST', path, token);
			expect(response.statusCode).toBe(401);
			expect(response.headers['www-authenticate']).toBe(
				'Bearer realm="vrata-admin-api", error="insufficient_user_authentication", acr_values="vrata:loa:2"',
			);
		}
		const noAcr = await key.sign({ acr: undefined });
		expect((await call('POST', 'things', noAcr)).statusCode).toBe(401);
	});
});

describe('admin-api permissions (fixed roles)', () => {
	it.each([
		[[], 403, 403, 403],
		[['viewer'], 200, 403, 403],
		[['admin'], 200, 201, 403],
		[['owner'], 200, 201, 201],
	] as const)(
		'roles %j: read %i, write %i, manage admins %i',
		async (granted, read, write, manage) => {
			roles.set(ADMIN_ID, granted);
			const token = await key.sign();
			expect((await call('GET', 'things', token)).statusCode).toBe(read);
			expect((await call('POST', 'things', token)).statusCode).toBe(write);
			expect((await call('POST', 'things/admins', token)).statusCode).toBe(manage);
		},
	);

	it('denies a guarded route that declares no permission', async () => {
		roles.set(ADMIN_ID, ['owner']);
		expect((await call('GET', 'things/undeclared', await key.sign())).statusCode).toBe(403);
	});

	it('GET /v1/me tells who the caller is and what they may do', async () => {
		roles.set(ADMIN_ID, ['admin']);
		expect((await call('GET', 'me', await key.sign({ acr: 'vrata:loa:1' }))).json()).toEqual({
			sub: ADMIN_ID,
			roles: ['admin'],
			permissions: [
				'read',
				'view_users',
				'view_audit',
				'manage_applications',
				'manage_users',
				'manage_credentials',
				'manage_organization',
				'create_realms',
			],
			mfa: false,
			account: {
				id: ADMIN_ID,
				email: 'ann@example.test',
				emailVerified: true,
				displayName: null,
				avatar: null,
				status: 'active',
				createdAt: '2026-12-16T10:00:00.000Z',
				lastLoginAt: null,
				hasPassword: true,
				mfa: false,
				roles: [],
			},
		});
	});
});

describe('createAdminApiApp', () => {
	it('serves /v1/me behind the guard, and no API at all without auth', async () => {
		const withAuth = await createAdminApiApp(
			quiet(),
			{ extensions: [] },
			{ auth, services: fakeServices().services },
		);
		const without = await createAdminApiApp(quiet(), { extensions: [] });
		try {
			const inject = (target: NestFastifyApplication, headers = {}) =>
				target
					.getHttpAdapter()
					.getInstance()
					.inject({ method: 'GET', url: '/v1/me', headers });
			expect((await inject(withAuth.app)).statusCode).toBe(401);
			roles.set(ADMIN_ID, ['viewer']);
			expect(
				(await inject(withAuth.app, { authorization: `Bearer ${await key.sign()}` }))
					.statusCode,
			).toBe(200);
			expect((await inject(without.app)).statusCode).toBe(404);
		} finally {
			await withAuth.app.close();
			await without.app.close();
		}
	});
});
