// SPDX-License-Identifier: Apache-2.0
// ADR-0025: who has which picture, run as vrata_admin.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isUserAvatar, setAvatar, type AvatarOwner } from '../src/repositories/avatars.js';
import { createTestDatabase, makeOperator, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let acme: string;
let beta: string;
let system: string;
let ada: string;
const actor = { adminId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', requestId: 'req-1' };
const name = (letter: string) => `${letter.repeat(43)}.webp`;
const set = (realm: string, owner: AvatarOwner, avatar: string | null) =>
	t.as('vrata_admin', () => setAvatar(t.db, realm, owner, avatar, actor));

beforeAll(async () => {
	t = await createTestDatabase();
	const realm = (slug: string) =>
		t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ($1, $1) returning id as value`,
			[slug],
		);
	[acme, beta, system] = [await realm('acme'), await realm('beta'), await realm('system')];
	ada = await t.scalar<string>(
		`insert into vrata.users (realm_id, email) values ($1, 'ada@example.test') returning id as value`,
		[acme],
	);
	await t.pg.query(
		`insert into vrata.oidc_clients (id, realm_id, metadata) values ('shop', $1, '{}'), ('console', $2, '{}')`,
		[acme, system],
	);
	await t.pg.query(
		`insert into vrata.users (id, realm_id, email) values ($1, $2, 'operator@example.test')`,
		[actor.adminId, system],
	);
	await makeOperator(t, actor.adminId);
}, 60_000);
afterAll(() => t.close());

describe('setAvatar', () => {
	it('sets, replaces and removes one, and says which file is not needed any more', async () => {
		for (const owner of [
			{ type: 'realm' },
			{ type: 'user', id: ada },
			{ type: 'client', id: 'shop' },
		] as const) {
			expect(await set(acme, owner, name('a'))).toEqual({ ok: true, replaced: null });
			expect(await set(acme, owner, name('b'))).toEqual({ ok: true, replaced: name('a') });
			expect(await set(acme, owner, null)).toEqual({ ok: true, replaced: name('b') });
			expect(
				(
					await t.pg.query(
						`select action, target_type, outcome, details from vrata.audit_events
              where realm_id = $1 order by id desc limit 1`,
						[acme],
					)
				).rows[0],
			).toEqual({
				action: `${owner.type}.avatar_changed`,
				target_type: owner.type,
				outcome: 'success',
				details: { removed: true },
			});
		}
	});

	it('finds nobody of another realm, and never touches the client of the console', async () => {
		const missing = { ok: false, reason: 'not_found' };
		expect(await set(beta, { type: 'user', id: ada }, name('a'))).toEqual(missing);
		expect(await set(beta, { type: 'client', id: 'shop' }, name('a'))).toEqual(missing);
		expect(await set(system, { type: 'client', id: 'console' }, name('a'))).toEqual({
			ok: false,
			reason: 'system_realm',
		});
	});

	it('SEC-FILE-03: the idp finds a picture of a user of this realm only', async () => {
		await set(acme, { type: 'user', id: ada }, name('c'));
		await set(acme, { type: 'realm' }, name('d'));
		const asked = (realm: string, avatar: string) =>
			t.as('vrata_idp', () => isUserAvatar(t.db, realm, avatar));
		expect(await asked(acme, name('c'))).toBe(true);
		expect(await asked(beta, name('c'))).toBe(false);
		expect(await asked(acme, name('d'))).toBe(false);
	});

	it('SEC-FILE-02: the database refuses a name that we did not make', async () => {
		for (const wrong of ['../../x.webp', 'x.webp', `${'a'.repeat(43)}.svg`, ''])
			await expect(set(acme, { type: 'realm' }, wrong)).rejects.toThrow();
	});

	it('SEC-DATA-02: only admin-api changes them', async () => {
		for (const table of ['users', 'realms', 'oidc_clients'])
			for (const role of ['vrata_idp', 'vrata_admin', 'vrata_worker'])
				expect([
					table,
					role,
					await t.scalar(
						`select has_column_privilege($1, $2, 'avatar', 'UPDATE') as value`,
						[role, `vrata.${table}`],
					),
				]).toEqual([table, role, role === 'vrata_admin']);
	});
});
