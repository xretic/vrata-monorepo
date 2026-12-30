// SPDX-License-Identifier: Apache-2.0
import { realmSettings } from '@vrata/contracts/realm-settings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	createRealm,
	getRealmBranding,
	listRealms,
	setRealmBranding,
} from '../src/repositories/realm-admin.js';
import { findRealmBySlug } from '../src/repositories/realms.js';
import { ensureSigningKeys, loadSigningKeys } from '../src/repositories/signing-keys.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;

beforeAll(async () => {
	t = await createTestDatabase();
	await t.pg.query(`insert into vrata.realms (slug, display_name) values ('acme', 'Acme')`);
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('findRealmBySlug', () => {
	it('finds a realm as the idp role', async () => {
		const realm = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'acme'));
		expect(realm).toMatchObject({ slug: 'acme', displayName: 'Acme' });
		expect(realm?.id).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('returns undefined for an unknown slug', async () => {
		expect(await t.as('vrata_idp', () => findRealmBySlug(t.db, 'nobody'))).toBeUndefined();
	});
});

describe('organizations (B1.27), as vrata_admin', () => {
	const actor = { adminId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', requestId: 'req-1' };
	const input = { displayName: 'Beta', locale: 'ru', registrationEnabled: true } as const;
	const create = (slug: string) =>
		t.as('vrata_admin', () => createRealm(t.db, { ...input, slug }, actor));
	const audits = async (slug: string) =>
		(
			await t.pg.query(
				`select e.action, e.outcome, e.actor_id, e.target_type, e.target_id, e.details
           from vrata.audit_events e join vrata.realms r on r.id = e.realm_id
          where r.slug = $1 order by e.id`,
				[slug],
			)
		).rows;

	it('SEC-DATA-05: creates a realm with settings the idp accepts, and audits it there', async () => {
		const created = await create('beta');
		expect(created).toMatchObject({ ok: true, realm: { slug: 'beta', displayName: 'Beta' } });
		const stored = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'beta'));
		expect(realmSettings.parse(stored?.settings)).toMatchObject({
			locale: 'ru',
			registration: { enabled: true },
			mfa: { required: false },
		});
		expect(await audits('beta')).toEqual([
			{
				action: 'realm.created',
				outcome: 'success',
				actor_id: actor.adminId,
				target_type: 'realm',
				target_id: 'beta',
				details: { registrationEnabled: true },
			},
		]);
	});

	it('refuses a taken slug, changes nothing and audits the attempt', async () => {
		const before = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'acme'));
		expect(await create('acme')).toEqual({ ok: false, reason: 'slug_taken' });
		expect(await t.as('vrata_idp', () => findRealmBySlug(t.db, 'acme'))).toEqual(before);
		expect(await audits('acme')).toMatchObject([
			{ action: 'realm.created', outcome: 'failure', details: { reason: 'slug_taken' } },
		]);
	});

	it('gets signing keys of its own from the idp', async () => {
		const keyring = testKeyring();
		const kids = async (slug: string) => {
			const realm = await t.as('vrata_idp', () => findRealmBySlug(t.db, slug));
			if (realm === undefined) throw new Error('no realm');
			return t.as('vrata_idp', async () => {
				await ensureSigningKeys(t.db, keyring, realm.id, { algorithms: ['ES256'] });
				const { publicJwks } = await loadSigningKeys(t.db, keyring, realm.id);
				return publicJwks.map((jwk) => jwk['kid']);
			});
		};
		const [acme, beta] = [await kids('acme'), await kids('beta')];
		expect(beta.length).toBeGreaterThan(0);
		expect(acme.filter((kid) => beta.includes(kid))).toEqual([]);
	});

	it('lists realms by slug, in pages', async () => {
		const list = (page: { limit: number; after?: string }) =>
			t.as('vrata_admin', () => listRealms(t.db, page));
		expect((await list({ limit: 10 })).map((realm) => realm.slug)).toEqual(['acme', 'beta']);
		expect((await list({ limit: 1 })).map((realm) => realm.slug)).toEqual(['acme']);
		expect((await list({ limit: 10, after: 'acme' })).map((realm) => realm.slug)).toEqual([
			'beta',
		]);
	});

	it('F1.2, SEC-DATA-05: saves how the sign-in pages look, tells the idp and audits it', async () => {
		const { rows } = await t.pg.query<{ id: string }>(
			`insert into vrata.realms (slug, display_name) values ('look', 'Look') returning id`,
		);
		const id = rows[0]?.id ?? '';
		const read = () => t.as('vrata_admin', () => getRealmBranding(t.db, id));
		expect(await read()).toEqual({ logo: null, primaryColor: null });
		const logo = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n and the picture itself')}`;
		const look = { logo, primaryColor: '#1f4b8f' };
		await t.as('vrata_admin', () => setRealmBranding(t.db, id, look, actor));
		expect(await read()).toEqual(look);
		expect((await t.as('vrata_idp', () => findRealmBySlug(t.db, 'look')))?.branding).toEqual(
			look,
		);
		expect(await audits('look')).toEqual([
			{
				action: 'realm.branding_changed',
				outcome: 'success',
				actor_id: actor.adminId,
				target_type: 'realm',
				target_id: 'look',
				details: { logo: true, primaryColor: '#1f4b8f' },
			},
		]);
		const events = await t.pg.query(
			`select type, payload from vrata.domain_events where realm_id = $1`,
			[id],
		);
		expect(events.rows).toEqual([{ type: 'realm.changed', payload: { slug: 'look' } }]);
		await t.as('vrata_admin', () =>
			setRealmBranding(t.db, id, { logo: null, primaryColor: null }, actor),
		);
		expect(await read()).toEqual({ logo: null, primaryColor: null });
	});

	it('SEC-WEB-04: what does not match the contract counts as not set', async () => {
		const { rows } = await t.pg.query<{ id: string }>(
			`insert into vrata.realms (slug, display_name, branding)
			 values ('odd', 'Odd', '{"logo":"https://evil.example/x.png"}') returning id`,
		);
		expect(await t.as('vrata_admin', () => getRealmBranding(t.db, rows[0]?.id ?? ''))).toEqual({
			logo: null,
			primaryColor: null,
		});
	});

	it('SEC-SESS-05: keeps the session limits of the organization', async () => {
		const session = { idleMinutes: 60, absoluteMinutes: 480 };
		await t.as('vrata_admin', () =>
			createRealm(t.db, { ...input, slug: 'strict', session }, actor),
		);
		const found = await t.as('vrata_idp', () => findRealmBySlug(t.db, 'strict'));
		expect(realmSettings.parse(found?.settings).session).toEqual(session);
		expect(await audits('strict')).toMatchObject([{ details: { session } }]);
	});
});
