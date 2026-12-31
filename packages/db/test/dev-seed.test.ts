// SPDX-License-Identifier: Apache-2.0
// B1.3: the development seed, and what a second run changes.
import { randomToken, verifyPassword } from '@vrata/crypto';
import { realmSettings } from '@vrata/contracts/realm-settings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAllAuditChains } from '../src/repositories/audit.js';
import { bootstrapOwner } from '../src/repositories/bootstrap.js';
import { findClient } from '../src/repositories/clients.js';
import { findPasswordLogin } from '../src/repositories/credentials.js';
import { seedDevelopment, type DevSeedInput } from '../src/repositories/dev-seed.js';
import { findEmailLinkPages } from '../src/repositories/mail-recipients.js';
import { findRealmBySlug } from '../src/repositories/realms.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
const kek = testKeyring();
const input: DevSeedInput = {
	consoleUrl: 'https://console.localhost',
	demoUrl: 'https://demo.localhost',
	consoleSecret: randomToken(),
	demoSecret: randomToken(),
};
const seed = (changes: Partial<DevSeedInput> = {}, ring = kek) =>
	t.as('vrata_owner', () => seedDevelopment(t.db, ring, { ...input, ...changes }));

async function realm(slug: string) {
	const found = await t.as('vrata_idp', () => findRealmBySlug(t.db, slug));
	if (found === undefined) throw new Error(`no realm ${slug}`);
	return found;
}
/** What the idp gives oidc-provider. */
const client = async (slug: string, clientId: string, ring = kek) => {
	const { id } = await realm(slug);
	return t.as('vrata_idp', () => findClient(t.db, ring, id, clientId));
};
const login = async (email: string) => {
	const { id } = await realm('default');
	return t.as('vrata_idp', () => findPasswordLogin(t.db, id, email));
};
const count = (table: string) =>
	t.scalar<number>(`select count(*)::int as value from vrata.${table}`);

beforeAll(async () => {
	t = await createTestDatabase();
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('seedDevelopment', () => {
	let first: Awaited<ReturnType<typeof seed>>;

	it('creates both realms with settings the idp accepts', async () => {
		first = await seed();
		expect(realmSettings.parse((await realm('system')).settings).mfa.required).toBe(true);
		expect(realmSettings.parse((await realm('default')).settings).registration.enabled).toBe(
			true,
		);
	});

	it('creates the clients of the console and the demo app with their own secrets', async () => {
		expect(await client('system', 'console')).toMatchObject({
			client_secret: input.consoleSecret,
			first_party: true,
			redirect_uris: ['https://console.localhost/auth/callback'],
			post_logout_redirect_uris: ['https://console.localhost/'],
			grant_types: ['authorization_code', 'refresh_token'],
			token_endpoint_auth_method: 'client_secret_basic',
		});
		expect(await client('default', 'demo-rp')).toMatchObject({
			client_secret: input.demoSecret,
			first_party: false,
			link_pages: true,
		});
		// SEC-API-02: a site has nothing to redirect to.
		expect(await client('default', 'demo-rp')).not.toHaveProperty('redirect_uris');
		const links = (realmId: string, id: string) =>
			t.as('vrata_worker', () => findEmailLinkPages(t.db, realmId, id));
		expect(await links((await realm('default')).id, 'demo-rp')).toEqual({
			verifyEmailUri: 'https://demo.localhost/account/verify-email',
			resetPasswordUri: 'https://demo.localhost/account/reset-password',
		});
		expect(await links((await realm('system')).id, 'console')).toEqual({
			verifyEmailUri: null,
			resetPasswordUri: null,
		});
		expect(await client('default', 'console')).toBeUndefined();
	});

	it('creates users who can sign in with the password it returns, and no administrator', async () => {
		expect(first.users.map((user) => user.email)).toEqual([
			'alice@example.test',
			'bob@example.test',
		]);
		const [alice, bob] = first.users;
		expect(alice?.password).not.toBe(bob?.password);
		const stored = await login('alice@example.test');
		expect(await verifyPassword(stored?.hash ?? '', alice?.password ?? '')).toBe(true);
		// SEC-AUTH-11: the first administrator still comes from the bootstrap command only.
		expect(await count('user_roles')).toBe(0);
	});

	it('a second run changes nothing that exists and does not know the passwords', async () => {
		const before = await login('alice@example.test');
		const { users } = await seed();
		expect(users.map((user) => user.password)).toEqual([undefined, undefined]);
		expect((await login('alice@example.test'))?.hash).toBe(before?.hash);
		expect([await count('realms'), await count('oidc_clients'), await count('users')]).toEqual([
			2, 2, 2,
		]);
	});

	it('brings the clients in line with new addresses, secrets and a new KEK', async () => {
		const ring = testKeyring();
		const consoleSecret = randomToken();
		await seed({ consoleUrl: 'https://console.dev.localhost', consoleSecret }, ring);
		expect(await client('system', 'console', ring)).toMatchObject({
			client_secret: consoleSecret,
			redirect_uris: ['https://console.dev.localhost/auth/callback'],
		});
	});

	it('sets new passwords only when asked to', async () => {
		const { users } = await seed({ newPasswords: true });
		const stored = await login('bob@example.test');
		expect(await verifyPassword(stored?.hash ?? '', users[1]?.password ?? '')).toBe(true);
		expect(await verifyPassword(stored?.hash ?? '', first.users[1]?.password ?? '')).toBe(
			false,
		);
	});

	it('SEC-AUTH-11: leaves room for the first administrator, whichever comes first', async () => {
		const owner = await t.as('vrata_admin', () => bootstrapOwner(t.db, 'root@example.test'));
		expect(owner.ok).toBe(true);
		await seed();
		expect(await count('user_roles')).toBe(1);
	});

	it('SEC-DATA-05: is on the audit chain of both realms', async () => {
		const reports = await t.as('vrata_owner', () => verifyAllAuditChains(t.db));
		expect(reports.map((report) => [report.realm, report.result.ok])).toEqual([
			['default', true],
			['system', true],
		]);
		expect(
			await t.scalar<number>(
				`select count(distinct realm_id)::int as value from vrata.audit_events where action = 'dev.seeded'`,
			),
		).toBe(2);
	});

	it('does not take over a client of another realm, and then writes nothing', async () => {
		await t.pg.exec(
			`update vrata.oidc_clients set realm_id = (select id from vrata.realms where slug = 'default')
         where id = 'console'`,
		);
		const events = await count('audit_events');
		await expect(seed()).rejects.toThrow('client console already exists in another realm');
		expect(await count('audit_events')).toBe(events);
	});
});
