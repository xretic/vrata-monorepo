// SPDX-License-Identifier: Apache-2.0
// B1.20: client, user and audit management for admin-api, run as vrata_admin.
import { parseKeyring, randomToken, type Keyring } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queryAuditEvents } from '../src/repositories/audit-query.js';
import {
	createClient,
	getClient,
	listClients,
	rotateClientSecret,
	setClientEmailLinks,
	setClientHeadless,
	type EmailLinkPages,
	updateClient,
} from '../src/repositories/client-admin.js';
import { findClient } from '../src/repositories/clients.js';
import { findEmailLinkPages } from '../src/repositories/mail-recipients.js';
import { createOidcPayloadStore, oidcIdHash } from '../src/repositories/oidc-payloads.js';
import {
	getUser,
	revokeUserSessions,
	searchUsers,
	setUserStatus,
} from '../src/repositories/user-admin.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
const kek = testKeyring();
let keyring: Keyring;
let acme: string;
let beta: string;
const actor = { adminId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', requestId: 'req-1' };
const admin = <T>(work: () => Promise<T>) => t.as('vrata_admin', work);
const spec = {
	name: 'Shop',
	redirectUris: ['https://shop.example.test/callback'],
	postLogoutRedirectUris: [],
	grantTypes: ['authorization_code', 'refresh_token'] as const,
};

const lastAudit = async (realmId: string) =>
	(
		await t.pg.query<{
			action: string;
			outcome: string;
			actor_id: string;
			target_id: string;
			details: unknown;
		}>(
			`select action, outcome, actor_id, target_id, details from vrata.audit_events
        where realm_id = $1 order by id desc limit 1`,
			[realmId],
		)
	).rows[0];

async function user(email: string, realmId = acme): Promise<string> {
	return t.scalar<string>(
		`insert into vrata.users (realm_id, email) values ($1, $2) returning id as value`,
		[realmId, email],
	);
}

beforeAll(async () => {
	t = await createTestDatabase();
	keyring = parseKeyring(`${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);
	acme = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ('acme', 'Acme') returning id as value`,
	);
	beta = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ('beta', 'Beta') returning id as value`,
	);
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('SEC-API-02: the headless API is turned on per client', () => {
	const create = (realmId: string, clientId: string, type: 'confidential' | 'public') =>
		admin(() =>
			createClient(
				t.db,
				keyring,
				realmId,
				{ ...spec, clientId, type, firstParty: false },
				actor,
			),
		);
	const set = (realmId: string, clientId: string, enabled: boolean) =>
		admin(() => setClientHeadless(t.db, realmId, clientId, enabled, actor));
	const read = async (realmId: string, clientId: string) =>
		(await admin(() => getClient(t.db, realmId, clientId)))?.headless;
	let gamma: string;

	beforeAll(async () => {
		gamma = await t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ('gamma', 'Gamma') returning id as value`,
		);
	});

	it('is off for a new client, and goes on and off with an audit event', async () => {
		expect(await create(gamma, 'site', 'confidential')).toMatchObject({
			ok: true,
			client: { headless: false },
		});
		expect(await set(gamma, 'site', true)).toMatchObject({
			ok: true,
			client: { headless: true },
		});
		expect(await lastAudit(gamma)).toMatchObject({
			action: 'client.headless_changed',
			outcome: 'success',
			actor_id: actor.adminId,
			target_id: 'site',
			details: { enabled: true },
		});
		// Saving the client's other settings does not touch it.
		await admin(() => updateClient(t.db, gamma, 'site', { ...spec, name: 'Site' }, actor));
		expect(await read(gamma, 'site')).toBe(true);
		expect(await set(gamma, 'site', false)).toMatchObject({ client: { headless: false } });
	});

	it('is refused for a public client', async () => {
		await create(gamma, 'site-spa', 'public');
		expect(await set(gamma, 'site-spa', true)).toEqual({ ok: false, reason: 'public_client' });
		expect(await read(gamma, 'site-spa')).toBe(false);
		expect(await lastAudit(gamma)).toMatchObject({
			action: 'client.headless_changed',
			outcome: 'failure',
			details: { reason: 'public_client' },
		});
	});

	it('SEC-API-06: takes pages for links in e-mails, with their addresses in the audit log', async () => {
		const pages = {
			verifyEmailUri: 'https://site.example.test/verify',
			resetPasswordUri: 'https://site.example.test/reset',
		};
		const none = { verifyEmailUri: null, resetPasswordUri: null };
		const links = (realmId: string, clientId: string, value: EmailLinkPages) =>
			admin(() => setClientEmailLinks(t.db, realmId, clientId, value, actor));
		const forWorker = (realmId: string, clientId: string) =>
			t.as('vrata_worker', () => findEmailLinkPages(t.db, realmId, clientId));
		await create(gamma, 'links', 'confidential');
		expect(await links(gamma, 'links', pages)).toMatchObject({ ok: true, client: pages });
		expect(await lastAudit(gamma)).toMatchObject({
			action: 'client.email_links_changed',
			outcome: 'success',
			target_id: 'links',
			details: pages,
		});
		await admin(() => updateClient(t.db, gamma, 'links', { ...spec, name: 'L' }, actor));
		expect(await admin(() => getClient(t.db, gamma, 'links'))).toMatchObject(pages);

		// The worker gets them only while the site may use the API, and only in its own realm.
		expect(await forWorker(gamma, 'links')).toBeUndefined();
		await set(gamma, 'links', true);
		expect(await forWorker(gamma, 'links')).toEqual(pages);
		expect(await forWorker(acme, 'links')).toBeUndefined();
		expect(await forWorker(gamma, 'nobody')).toBeUndefined();

		await create(gamma, 'links-spa', 'public');
		expect(await links(gamma, 'links-spa', pages)).toEqual({
			ok: false,
			reason: 'public_client',
		});
		expect(await links(acme, 'links', pages)).toEqual({ ok: false, reason: 'not_found' });
		expect(await links(gamma, 'links', none)).toMatchObject({ ok: true, client: none });
	});

	it('is refused in the system realm', async () => {
		const system = await t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ('system', 'System') returning id as value`,
		);
		await create(system, 'site-admin', 'confidential');
		const verifyEmailUri = 'https://site.example.test/verify';
		expect(
			await admin(() =>
				setClientEmailLinks(
					t.db,
					system,
					'site-admin',
					{ verifyEmailUri, resetPasswordUri: null },
					actor,
				),
			),
		).toEqual({ ok: false, reason: 'system_realm' });
		expect(await set(system, 'site-admin', true)).toEqual({
			ok: false,
			reason: 'system_realm',
		});
		expect(await read(system, 'site-admin')).toBe(false);
	});

	it('does not find a client of another realm', async () => {
		expect(await set(beta, 'site', true)).toEqual({ ok: false, reason: 'not_found' });
		expect(await read(gamma, 'site')).toBe(false);
	});
});

describe('clients', () => {
	it('creates a confidential client: the secret is returned once and works in the idp', async () => {
		const created = await admin(() =>
			createClient(
				t.db,
				keyring,
				acme,
				{ ...spec, clientId: 'shop', type: 'confidential', firstParty: false },
				actor,
			),
		);
		if (!created.ok) throw new Error('not created');
		expect(created.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(created.client).toMatchObject({
			clientId: 'shop',
			type: 'confidential',
			name: 'Shop',
		});
		expect(created.client).not.toHaveProperty('secret');
		const stored = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'shop'));
		expect(stored).toMatchObject({
			client_secret: created.secret,
			redirect_uris: spec.redirectUris,
			response_types: ['code'],
			token_endpoint_auth_method: 'client_secret_basic',
		});
		expect(await lastAudit(acme)).toMatchObject({
			action: 'client.created',
			outcome: 'success',
			actor_id: actor.adminId,
			target_id: 'shop',
		});
		expect(JSON.stringify(await lastAudit(acme))).not.toContain(created.secret);
	});

	it('creates public clients without a secret and refuses a taken client_id from any realm', async () => {
		const created = await admin(() =>
			createClient(
				t.db,
				keyring,
				acme,
				{ ...spec, clientId: 'spa', type: 'public', firstParty: true },
				actor,
			),
		);
		expect(created).toMatchObject({ ok: true, client: { type: 'public', firstParty: true } });
		expect(created).not.toHaveProperty('secret');
		const stored = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'spa'));
		expect(stored).toMatchObject({ token_endpoint_auth_method: 'none' });
		expect(stored).not.toHaveProperty('client_secret');

		const taken = await admin(() =>
			createClient(
				t.db,
				keyring,
				beta,
				{ ...spec, clientId: 'shop', type: 'public', firstParty: false },
				actor,
			),
		);
		expect(taken).toEqual({ ok: false, reason: 'client_id_taken' });
		expect(await lastAudit(beta)).toMatchObject({
			action: 'client.created',
			outcome: 'failure',
		});
	});

	it('lists and reads clients of one realm only, in pages', async () => {
		const first = await admin(() => listClients(t.db, acme, { limit: 1 }));
		expect(first.map((c) => c.clientId)).toEqual(['shop']);
		const next = await admin(() => listClients(t.db, acme, { limit: 10, after: 'shop' }));
		expect(next.map((c) => c.clientId)).toEqual(['spa']);
		expect(await admin(() => listClients(t.db, beta, { limit: 10 }))).toEqual([]);
		expect(await admin(() => getClient(t.db, beta, 'shop'))).toBeUndefined();
		expect(await admin(() => getClient(t.db, acme, 'shop'))).toMatchObject({
			clientId: 'shop',
		});
	});

	it('one damaged client document does not hide the others', async () => {
		const damage = (value: string) =>
			t.pg.query(
				`update vrata.oidc_clients
            set metadata = jsonb_set(metadata, '{redirect_uris}', $1::jsonb) where id = 'spa'`,
				[value],
			);
		await t.pg.exec(`update vrata.oidc_clients
      set metadata = jsonb_set(metadata, '{grant_types}', '["authorization_code", "future"]')
      where id = 'spa'`);
		expect(await admin(() => getClient(t.db, acme, 'spa'))).toMatchObject({
			grantTypes: ['authorization_code'],
			redirectUris: spec.redirectUris,
		});
		await damage('"not a list"');
		const all = await admin(() => listClients(t.db, acme, { limit: 10 }));
		expect(all.map((c) => c.clientId)).toEqual(['shop', 'spa']);
		expect(all[1]?.redirectUris).toEqual([]);
		await damage(JSON.stringify(spec.redirectUris));
	});

	it('updates the spec, keeps type and secret, and audits which fields changed', async () => {
		const before = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'shop'));
		const updated = await admin(() =>
			updateClient(
				t.db,
				acme,
				'shop',
				{ ...spec, name: 'Shop 2', grantTypes: ['client_credentials'] },
				actor,
			),
		);
		expect(updated).toMatchObject({
			name: 'Shop 2',
			type: 'confidential',
			grantTypes: ['client_credentials'],
		});
		const after = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'shop'));
		expect(after).toMatchObject({ client_secret: before?.client_secret, response_types: [] });
		expect(await lastAudit(acme)).toMatchObject({
			action: 'client.updated',
			details: { changed: ['name', 'grantTypes'] },
		});
		expect(await admin(() => updateClient(t.db, beta, 'shop', spec, actor))).toBeUndefined();
		expect(await lastAudit(beta)).toMatchObject({
			action: 'client.updated',
			outcome: 'failure',
		});
	});

	it('rotates the secret of confidential clients only', async () => {
		const before = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'shop'));
		const rotated = await admin(() => rotateClientSecret(t.db, keyring, acme, 'shop', actor));
		if (!rotated.ok) throw new Error('not rotated');
		expect(rotated.secret).not.toBe(before?.client_secret);
		expect(
			await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'shop')),
		).toMatchObject({
			client_secret: rotated.secret,
		});
		expect(await lastAudit(acme)).toMatchObject({
			action: 'client.secret_rotated',
			outcome: 'success',
		});
		expect(await admin(() => rotateClientSecret(t.db, keyring, acme, 'spa', actor))).toEqual({
			ok: false,
			reason: 'public_client',
		});
		expect(await admin(() => rotateClientSecret(t.db, keyring, beta, 'shop', actor))).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect(await lastAudit(beta)).toMatchObject({
			action: 'client.secret_rotated',
			outcome: 'failure',
		});
	});
});

describe('users', () => {
	let ann: string;
	let bob: string;

	beforeAll(async () => {
		ann = await user('ann@example.test');
		bob = await user('bob_1@example.test');
		await user('bobX1@example.test');
		await user('ann@example.test', beta);
		await t.pg.query(
			`insert into vrata.totp_credentials (realm_id, user_id, secret_enc, confirmed_at) values ((select realm_id from vrata.users where id = $1), $1, '\\x00', now())`,
			[ann],
		);
	});

	it('searches by e-mail prefix, case-insensitively, with literal wildcards and pages', async () => {
		const emails = async (query: Parameters<typeof searchUsers>[2]) =>
			(await admin(() => searchUsers(t.db, acme, query))).map((u) => u.email);
		expect(await emails({ limit: 10 })).toEqual([
			'ann@example.test',
			'bob_1@example.test',
			'bobX1@example.test',
		]);
		expect(await emails({ limit: 10, email: 'BOB_' })).toEqual(['bob_1@example.test']);
		expect(await emails({ limit: 10, email: '%' })).toEqual([]);
		expect(await emails({ limit: 1, after: ann })).toEqual(['bob_1@example.test']);
		expect(await emails({ limit: 1, after: 'not-a-uuid' })).toEqual([]);
	});

	it('reads one user with password and MFA state, never across realms', async () => {
		expect(await admin(() => getUser(t.db, acme, ann))).toMatchObject({
			email: 'ann@example.test',
			status: 'active',
			emailVerified: false,
			hasPassword: false,
			mfa: true,
		});
		expect(await admin(() => getUser(t.db, acme, bob))).toMatchObject({ mfa: false });
		expect(await admin(() => getUser(t.db, beta, ann))).toBeUndefined();
		expect(await admin(() => getUser(t.db, acme, "1' or '1'='1"))).toBeUndefined();
	});

	it('disabling revokes every session and token of the user in that realm only', async () => {
		const store = (realmId: string, model: string) =>
			createOidcPayloadStore(t.db, kek, realmId, model);
		await t.as('vrata_idp', async () => {
			await store(acme, 'Session').upsert('s1', { accountId: bob, loginTs: 1 }, 600);
			await store(acme, 'RefreshToken').upsert('r1', { accountId: bob, grantId: 'g1' }, 600);
			await store(acme, 'Session').upsert('s2', { accountId: ann, loginTs: 1 }, 600);
			await store(beta, 'Session').upsert('s3', { accountId: bob, loginTs: 1 }, 600);
		});
		expect(await admin(() => setUserStatus(t.db, acme, bob, 'disabled', actor))).toEqual({
			ok: true,
			revoked: 2,
		});
		const left = await t.pg.query<{ id: string }>(
			`select id from vrata.oidc_payloads order by id`,
		);
		expect(left.rows.map((row) => row.id)).toEqual([oidcIdHash('s2'), oidcIdHash('s3')].sort());
		expect(await admin(() => getUser(t.db, acme, bob))).toMatchObject({ status: 'disabled' });
		expect(await lastAudit(acme)).toMatchObject({
			action: 'user.disabled',
			details: { revoked: 2 },
		});
		const events = await t.pg.query<{ type: string; payload: unknown }>(
			`select type, payload from vrata.domain_events where payload->>'userId' = $1`,
			[bob],
		);
		expect(events.rows).toEqual([
			{ type: 'session.revoked', payload: { userId: bob, reason: 'admin' } },
		]);

		expect(await admin(() => setUserStatus(t.db, acme, bob, 'active', actor))).toEqual({
			ok: true,
			revoked: 0,
		});
		expect(await lastAudit(acme)).toMatchObject({ action: 'user.enabled', outcome: 'success' });
		expect(await admin(() => setUserStatus(t.db, beta, bob, 'disabled', actor))).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect(await admin(() => setUserStatus(t.db, acme, 'x', 'disabled', actor))).toEqual({
			ok: false,
			reason: 'not_found',
		});
	});

	it('SEC-AUTH-07: revokes sessions on request, voids earlier sign-ins and audits it', async () => {
		const revokedAt = (id: string) =>
			t.scalar<Date | null>(
				`select sessions_revoked_at as value from vrata.users where id = $1`,
				[id],
			);
		// Also when run alone (`pnpm test -t SEC-`): the same record as in the test above.
		await t.as('vrata_idp', () =>
			createOidcPayloadStore(t.db, kek, acme, 'Session').upsert(
				's2',
				{ accountId: ann, loginTs: 1 },
				600,
			),
		);
		expect(await revokedAt(ann)).toBeNull();
		expect(await admin(() => revokeUserSessions(t.db, acme, ann, actor))).toEqual({
			ok: true,
			revoked: 1,
		});
		expect(await revokedAt(ann)).toBeInstanceOf(Date);
		expect(await lastAudit(acme)).toMatchObject({
			action: 'user.sessions_revoked',
			target_id: ann,
		});
		expect(await admin(() => revokeUserSessions(t.db, beta, bob, actor))).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect(await lastAudit(beta)).toMatchObject({
			action: 'user.sessions_revoked',
			outcome: 'failure',
		});
		expect(await admin(() => revokeUserSessions(t.db, acme, 'x', actor))).toEqual({
			ok: false,
			reason: 'not_found',
		});
	});

	it('SEC-DATA-02: only vrata_admin may call revoke_user_grants, and it has no table access', async () => {
		const may = (role: string) =>
			t.scalar<boolean>(
				`select has_function_privilege($1, 'vrata.revoke_user_grants(uuid, uuid)', 'EXECUTE') as value`,
				[role],
			);
		expect(await may('vrata_admin')).toBe(true);
		expect(await may('vrata_idp')).toBe(false);
		expect(await may('vrata_worker')).toBe(false);
		await expect(admin(() => t.pg.query('select * from vrata.oidc_payloads'))).rejects.toThrow(
			/permission denied/,
		);
		await expect(
			admin(() => t.pg.query('select vrata.revoke_user_grants(null, null)')),
		).rejects.toThrow('realm and user are required');
	});
});

describe('queryAuditEvents', () => {
	it('returns newest first, filtered, in pages, for one realm', async () => {
		const all = await admin(() => queryAuditEvents(t.db, acme, { limit: 100 }));
		expect(all.length).toBeGreaterThan(5);
		const ids = all.map((e) => BigInt(e.id));
		expect([...ids].sort((a, b) => (a < b ? 1 : -1))).toEqual(ids);
		expect(all.every((e) => typeof e.id === 'string')).toBe(true);

		const [newest, second] = await admin(() => queryAuditEvents(t.db, acme, { limit: 2 }));
		const page = await admin(() =>
			queryAuditEvents(t.db, acme, { limit: 1, before: BigInt(newest?.id ?? '0') }),
		);
		expect(page.map((e) => e.id)).toEqual([second?.id]);

		const rotations = await admin(() =>
			queryAuditEvents(t.db, acme, {
				limit: 10,
				action: 'client.secret_rotated',
				targetType: 'client',
				targetId: 'shop',
			}),
		);
		expect(rotations).toHaveLength(1);
		expect(rotations[0]).toMatchObject({
			actorType: 'admin',
			actorId: actor.adminId,
			requestId: 'req-1',
		});
		expect(
			await admin(() => queryAuditEvents(t.db, acme, { limit: 10, actorId: 'nobody' })),
		).toEqual([]);
		const betaEvents = await admin(() => queryAuditEvents(t.db, beta, { limit: 100 }));
		expect(betaEvents.every((e) => e.outcome === 'failure')).toBe(true);
	});
});
