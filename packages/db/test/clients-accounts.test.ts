// SPDX-License-Identifier: Apache-2.0
import { parseKeyring, randomToken, type Keyring } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findAccount } from '../src/repositories/accounts.js';
import { findClient, insertClient } from '../src/repositories/clients.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let keyring: Keyring;
let acme: string;
let beta: string;

const newKeyring = () =>
	parseKeyring(`${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);
const metadata = {
	redirect_uris: ['https://app.example.test/callback'],
	token_endpoint_auth_method: 'client_secret_basic',
};

beforeAll(async () => {
	t = await createTestDatabase();
	keyring = newKeyring();
	acme = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ('acme', 'A') returning id as value`,
	);
	beta = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ('beta', 'B') returning id as value`,
	);
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('clients', () => {
	it('stores the secret encrypted and returns it with the metadata to the idp', async () => {
		const secret = randomToken();
		await t.as('vrata_admin', () =>
			insertClient(t.db, keyring, {
				realmId: acme,
				clientId: 'web',
				metadata,
				secret,
				firstParty: true,
			}),
		);
		const stored = await t.scalar<number>(
			`select count(*)::int as value from vrata.oidc_clients
        where id = 'web' and position(convert_to($1, 'UTF8') in secret_enc) = 0`,
			[secret],
		);
		expect(stored).toBe(1);
		const client = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'web'));
		expect(client).toEqual({
			...metadata,
			client_id: 'web',
			client_secret: secret,
			first_party: true,
			link_pages: false,
		});
	});

	it('SEC-API-06: tells the idp whether the site has both pages for links', async () => {
		const client = { realmId: acme, clientId: 'site', metadata, secret: randomToken() };
		await t.as('vrata_admin', () => insertClient(t.db, keyring, client));
		const pages = async () =>
			(await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'site')))?.link_pages;
		expect(await pages()).toBe(false);
		const set = (column: string) =>
			t.pg.exec(
				`update vrata.oidc_clients set ${column} = 'https://a.example.test/' where id = 'site'`,
			);
		await set('verify_email_uri');
		expect(await pages()).toBe(false);
		await set('reset_password_uri');
		expect(await pages()).toBe(true);
	});

	it('returns public clients without a secret, and never a client of another realm', async () => {
		await t.as('vrata_admin', () =>
			insertClient(t.db, keyring, {
				realmId: acme,
				clientId: 'spa',
				metadata: { ...metadata, token_endpoint_auth_method: 'none' },
			}),
		);
		const client = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'spa'));
		expect(client).not.toHaveProperty('client_secret');
		expect(client?.first_party).toBe(false);
		expect(
			await t.as('vrata_idp', () => findClient(t.db, keyring, beta, 'spa')),
		).toBeUndefined();
		expect(
			await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'nobody')),
		).toBeUndefined();
	});

	it.each(['client_id', 'client_secret', 'first_party', 'link_pages'])(
		'refuses metadata that carries %s',
		async (key) => {
			await expect(
				insertClient(t.db, keyring, {
					realmId: acme,
					clientId: `bad-${key}`,
					metadata: { ...metadata, [key]: 'x' },
				}),
			).rejects.toThrow(/must not contain/);
		},
	);

	it('refuses a secret moved to another client row or read with another KEK', async () => {
		await insertClient(t.db, keyring, {
			realmId: acme,
			clientId: 'other',
			metadata,
			secret: randomToken(),
		});
		await t.pg.query(
			`update vrata.oidc_clients set secret_enc = (select secret_enc from vrata.oidc_clients where id = 'web')
        where id = 'other'`,
		);
		await expect(findClient(t.db, keyring, acme, 'other')).rejects.toThrow('decryption failed');
		await expect(findClient(t.db, newKeyring(), acme, 'web')).rejects.toThrow(
			'decryption failed',
		);
	});
});

describe('findAccount', () => {
	it('returns claims of an active user of the realm only', async () => {
		const id = await t.scalar<string>(
			`insert into vrata.users (realm_id, email, email_verified_at, display_name)
       values ($1, 'ada@example.test', now(), 'Ada') returning id as value`,
			[acme],
		);
		const disabled = await t.scalar<string>(
			`insert into vrata.users (realm_id, email, status) values ($1, 'off@example.test', 'disabled') returning id as value`,
			[acme],
		);
		expect(await t.as('vrata_idp', () => findAccount(t.db, acme, id))).toEqual({
			id,
			email: 'ada@example.test',
			emailVerified: true,
			displayName: 'Ada',
			avatar: null,
			sessionsRevokedAt: null,
		});
		expect(await findAccount(t.db, beta, id)).toBeUndefined();
		expect(await findAccount(t.db, acme, disabled)).toBeUndefined();
		expect(await findAccount(t.db, acme, 'not-a-uuid')).toBeUndefined();
		expect(
			await findAccount(t.db, acme, '00000000-0000-4000-8000-000000000000'),
		).toBeUndefined();
	});

	it('reports an unverified e-mail as unverified', async () => {
		const id = await t.scalar<string>(
			`insert into vrata.users (realm_id, email) values ($1, 'new@example.test') returning id as value`,
			[acme],
		);
		expect(await findAccount(t.db, acme, id)).toMatchObject({
			emailVerified: false,
			displayName: null,
		});
	});
});
