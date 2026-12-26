// SPDX-License-Identifier: Apache-2.0
// The console's own client on a new installation, and what later starts change.
import { randomToken } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAllAuditChains } from '../src/repositories/audit.js';
import { bootstrapOwner, SYSTEM_REALM } from '../src/repositories/bootstrap.js';
import { findClient } from '../src/repositories/clients.js';
import { putConsoleClient } from '../src/repositories/console-client.js';
import { findRealmBySlug } from '../src/repositories/realms.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
const kek = testKeyring();
const first = { url: 'https://console.example.test', secret: randomToken() };

const put = (input = first, ring = kek) =>
	t.as('vrata_owner', () => putConsoleClient(t.db, ring, input));
const stored = async (ring = kek) => {
	const realm = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'system'));
	return t.as('vrata_idp', () => findClient(t.db, ring, realm?.id ?? '', 'console'));
};
const events = async () =>
	(
		await t.pg.query<{ action: string; actor_type: string; details: unknown }>(
			`select action, actor_type, details from vrata.audit_events order by chain_seq`,
		)
	).rows;

beforeAll(async () => {
	t = await createTestDatabase();
}, 60_000);
afterAll(async () => {
	await t.close();
});

describe('putConsoleClient', () => {
	it('SEC-PROT-03: creates the first-party client with the exact addresses of the console', async () => {
		expect(await put()).toBe('created');
		expect(await stored()).toMatchObject({
			client_id: 'console',
			client_secret: first.secret,
			first_party: true,
			redirect_uris: ['https://console.example.test/auth/callback'],
			post_logout_redirect_uris: ['https://console.example.test/'],
			grant_types: ['authorization_code', 'refresh_token'],
			token_endpoint_auth_method: 'client_secret_basic',
		});
	});

	it('SEC-AUTH-11: the realm it creates requires a second factor and has no administrator', async () => {
		const realm = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'system'));
		expect(realm?.settings).toEqual(SYSTEM_REALM.settings);
		expect(await t.scalar<number>('select count(*)::int as value from vrata.users')).toBe(0);
		const owner = await t.as('vrata_admin', () => bootstrapOwner(t.db, 'root@example.test'));
		expect(owner.ok).toBe(true);
	});

	it('changes and records nothing when the configuration is the same', async () => {
		const before = await events();
		expect(await put()).toBe('unchanged');
		expect(await events()).toEqual(before);
	});

	it('SEC-DATA-05: records what changed, without the secret', async () => {
		const secret = randomToken();
		expect(await put({ ...first, secret })).toBe('updated');
		expect((await stored())?.client_secret).toBe(secret);
		expect(await put({ url: 'https://admin.example.test', secret })).toBe('updated');
		expect((await stored())?.['redirect_uris']).toEqual([
			'https://admin.example.test/auth/callback',
		]);
		const written = (await events()).filter(({ action }) => action.startsWith('client.'));
		expect(written).toEqual([
			{ action: 'client.created', actor_type: 'system', details: { firstParty: true } },
			{ action: 'client.updated', actor_type: 'system', details: { changed: ['secret'] } },
			{ action: 'client.updated', actor_type: 'system', details: { changed: ['settings'] } },
		]);
		const reports = await t.as('vrata_owner', () => verifyAllAuditChains(t.db));
		expect(reports.map(({ result }) => result.ok)).toEqual([true]);
	});

	it('SEC-API-02: turns the headless API off again for the console', async () => {
		const headless = () =>
			t.scalar<boolean>(
				`select headless as value from vrata.oidc_clients where id = 'console'`,
			);
		// admin-api refuses this in the system realm, so only SQL or a restored backup can do it.
		await t.pg.exec(`update vrata.oidc_clients set headless = true where id = 'console'`);
		const input = { ...first, secret: (await stored())?.client_secret ?? '' };
		await put(input);
		expect(await headless()).toBe(false);
		expect(await put(input)).toBe('unchanged');
	});

	it('stores the secret again when its KEK is gone', async () => {
		const ring = testKeyring();
		expect(await put(first, ring)).toBe('updated');
		expect((await stored(ring))?.client_secret).toBe(first.secret);
	});

	it('does not take over a client of another realm, and then writes nothing', async () => {
		await t.pg.exec(
			`insert into vrata.realms (slug, display_name) values ('other', 'Other');
			 update vrata.oidc_clients set realm_id = (select id from vrata.realms where slug = 'other')`,
		);
		const before = await events();
		await expect(put()).rejects.toThrow('client console already exists in another realm');
		expect(await events()).toEqual(before);
	});
});
