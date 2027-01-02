// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findMailRecipient } from '../src/repositories/mail-recipients.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let acme = '';
let other = '';
let user = '';

beforeAll(async () => {
	t = await createTestDatabase();
	const realm = (slug: string) =>
		t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ('${slug}', 'Realm ${slug}') returning id as value`,
		);
	acme = await realm('acme');
	other = await realm('other');
	user = await t.scalar<string>(
		`insert into vrata.users (realm_id, email) values ('${acme}', 'Ada@example.test') returning id as value`,
	);
}, 60_000);

afterAll(async () => {
	await t.close();
});

const find = (realmId: string, userId: string) =>
	t.as('vrata_worker', () => findMailRecipient(t.db, realmId, userId));

describe('findMailRecipient (B1.17)', () => {
	it('gives the worker the address as it is now, with the realm', async () => {
		expect(await find(acme, user)).toEqual({
			email: 'Ada@example.test',
			emailVerified: false,
			addressProven: false,
			active: true,
			realm: { id: acme, slug: 'acme', displayName: 'Realm acme', settings: {} },
			selfService: false,
		});
		await t.pg.exec(`update vrata.realms set created_by = '${user}' where id = '${acme}'`);
		expect(await find(acme, user)).toMatchObject({ selfService: true });
		await t.pg.exec(
			`update vrata.users set status = 'disabled', email_verified_at = now() where id = '${user}'`,
		);
		expect(await find(acme, user)).toMatchObject({ emailVerified: true, active: false });
	});

	it('finds nobody through another realm or by an unknown id', async () => {
		expect(await find(other, user)).toBeUndefined();
		expect(await find(acme, other)).toBeUndefined();
	});
});
