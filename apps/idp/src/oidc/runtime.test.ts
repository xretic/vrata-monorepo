// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Secret } from '@vrata/config';
import { randomToken } from '@vrata/crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createLogger } from '@vrata/logger';
import { Writable } from 'node:stream';
import {
	createOidcRuntime,
	limitAudit,
	loginAudit,
	signOutAudit,
	tokenReuseAudit,
	type OidcRuntimeConfig,
} from './runtime.js';

const logger = createLogger({
	service: 'idp-test',
	level: 'fatal',
	destination: new Writable({
		write: (_c, _e, done) => {
			done();
		},
	}),
});

const dir = mkdtempSync(join(tmpdir(), 'vrata-idp-runtime-'));

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

function config(): OidcRuntimeConfig {
	const kekFile = join(dir, 'kek');
	// A key generated for this test only, never a real one.
	writeFileSync(kekFile, `${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);
	return {
		vrataEnv: 'test',
		publicAuthUrl: 'https://auth.example.test',
		storage: { kind: 'local', directory: join(dir, 'media') },
		kekFile,
		cookieKeys: [new Secret(randomToken())],
		consoleRegistration: 'invited' as const,
		// Port 1 on loopback: nothing listens, so the first query fails fast.
		database: {
			host: '127.0.0.1',
			port: 1,
			name: 'vrata',
			user: 'vrata_idp',
			password: new Secret(randomToken()),
		},
		valkey: {
			url: 'redis://127.0.0.1:1',
			user: 'vrata',
			password: new Secret(randomToken()),
		},
	};
}

describe('createOidcRuntime', () => {
	it('wires the registry to the database and closes the pool', async () => {
		const runtime = await createOidcRuntime(config(), logger);
		expect(runtime.publicAuthUrl).toBe('https://auth.example.test');
		await expect(runtime.registry.get('acme')).rejects.toThrow();
		// A malformed slug never reaches the database.
		expect(await runtime.registry.get('../x')).toBeUndefined();
		// The interaction services exist and fail on the unreachable database like the registry.
		await expect(
			runtime.interaction?.login({
				realmId: 'r',
				outcome: 'failure',
				reason: 'unknown_account',
			}),
		).rejects.toThrow();
		await runtime.close();
	}, 30_000);

	it('refuses to start without a readable key-encryption key', async () => {
		await expect(
			createOidcRuntime({ ...config(), kekFile: join(dir, 'missing') }, logger),
		).rejects.toThrow();
	});
});

describe('signOutAudit', () => {
	it('SEC-DATA-05: records the user, the application and a bounded user agent', () => {
		const event = { accountId: 'user-1', clientId: 'web', ip: '203.0.113.9' };
		expect(signOutAudit('realm-1', { ...event, userAgent: 'x'.repeat(600) })).toEqual({
			realmId: 'realm-1',
			actorType: 'user',
			actorId: 'user-1',
			action: 'user.logout',
			targetType: 'user',
			targetId: 'user-1',
			outcome: 'success',
			ip: '203.0.113.9',
			userAgent: 'x'.repeat(512),
			details: { client_id: 'web' },
		});
		const bare = signOutAudit('realm-1', {
			...event,
			clientId: undefined,
			userAgent: undefined,
		});
		expect(bare.details).toEqual({});
		expect(bare).not.toHaveProperty('userAgent');
	});
});

describe('limitAudit', () => {
	it('SEC-DATA-05: records which limit and from where, and nothing that was typed', () => {
		expect(
			limitAudit({
				realmId: 'r1',
				limit: 'reset',
				ip: '203.0.113.7',
				userAgent: 'x'.repeat(600),
			}),
		).toEqual({
			realmId: 'r1',
			actorType: 'user',
			action: 'user.rate_limited',
			outcome: 'failure',
			ip: '203.0.113.7',
			userAgent: 'x'.repeat(512),
			details: { limit: 'reset' },
		});
		expect(limitAudit({ realmId: 'r1', limit: 'link' })).not.toHaveProperty('ip');
	});

	it('SEC-API-05: says when a site named the address', () => {
		const from = {
			realmId: 'r1',
			clientId: 'shop',
			ip: '203.0.113.7',
			headless: true,
		} as const;
		expect(limitAudit({ ...from, limit: 'sign_in' }).details).toEqual({
			limit: 'sign_in',
			client_id: 'shop',
			headless: true,
		});
		expect(loginAudit({ ...from, outcome: 'success', userId: 'u1' }).details).toEqual({
			method: 'password',
			client_id: 'shop',
			headless: true,
		});
	});
});

describe('tokenReuseAudit', () => {
	it('SEC-PROT-05: records the client as actor and the account as target, no token values', () => {
		expect(
			tokenReuseAudit('realm-1', {
				grantType: 'refresh_token',
				clientId: 'web',
				accountId: 'user-1',
			}),
		).toEqual({
			realmId: 'realm-1',
			actorType: 'client',
			actorId: 'web',
			action: 'token.reuse_detected',
			targetType: 'user',
			targetId: 'user-1',
			outcome: 'failure',
			details: { grant_type: 'refresh_token', grant_revoked: true },
		});
		expect(
			tokenReuseAudit('realm-1', {
				grantType: 'authorization_code',
				clientId: undefined,
				accountId: undefined,
			}),
		).toEqual({
			realmId: 'realm-1',
			actorType: 'client',
			action: 'token.reuse_detected',
			outcome: 'failure',
			details: { grant_type: 'authorization_code', grant_revoked: true },
		});
	});
});

describe('loginAudit', () => {
	it('records outcome, reason, client and address, never the typed e-mail', () => {
		expect(
			loginAudit({
				realmId: 'r1',
				outcome: 'failure',
				reason: 'unknown_account',
				clientId: 'web',
				ip: '203.0.113.7',
				userAgent: 'x'.repeat(600),
			}),
		).toEqual({
			realmId: 'r1',
			actorType: 'user',
			action: 'user.login',
			outcome: 'failure',
			ip: '203.0.113.7',
			userAgent: 'x'.repeat(512),
			details: { method: 'password', client_id: 'web', reason: 'unknown_account' },
		});
		expect(loginAudit({ realmId: 'r1', outcome: 'success', userId: 'u1' })).toEqual({
			realmId: 'r1',
			actorType: 'user',
			actorId: 'u1',
			targetType: 'user',
			targetId: 'u1',
			action: 'user.login',
			outcome: 'success',
			details: { method: 'password' },
		});
	});
});
