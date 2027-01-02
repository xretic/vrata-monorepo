// SPDX-License-Identifier: Apache-2.0
// B1.20: client, user and audit management for admin-api, run as vrata_admin.
import { hashPassword, parseKeyring, randomToken, type Keyring } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queryAuditEvents } from '../src/repositories/audit-query.js';
import {
	createClient,
	getClient,
	listClients,
	rotateClientSecret,
	updateClient,
} from '../src/repositories/client-admin.js';
import { findClient, insertClient } from '../src/repositories/clients.js';
import { findPasswordLogin } from '../src/repositories/credentials.js';
import { mintEmailToken } from '../src/repositories/email-tokens.js';
import { completePasswordReset } from '../src/repositories/password-reset.js';
import { setAvatar, type AvatarOwner } from '../src/repositories/avatars.js';
import { findEmailLinkPages, findMailRecipient } from '../src/repositories/mail-recipients.js';
import { createOidcPayloadStore, oidcIdHash } from '../src/repositories/oidc-payloads.js';
import { updateRealm } from '../src/repositories/realm-admin.js';
import {
	getUser,
	removeUserFactors,
	renameSelf,
	revokeUserSessions,
	searchUsers,
	setUserPassword,
	setUserStatus,
	updateUser,
} from '../src/repositories/user-admin.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, makeOperator, type TestDatabase } from './pglite.js';

let t: TestDatabase;
const kek = testKeyring();
let keyring: Keyring;
let acme: string;
let beta: string;
const actor = { adminId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', requestId: 'req-1' };
const admin = <T>(work: () => Promise<T>) => t.as('vrata_admin', work);
const spec = {
	name: 'Shop',
	verifyEmailUri: 'https://shop.example.test/verify',
	resetPasswordUri: 'https://shop.example.test/reset',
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

const realmOf = (slug: string) =>
	t.scalar<string>(`select id as value from vrata.realms where slug = $1`, [slug]);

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
	// Who acts is asked for again in every change, so they have to be somebody.
	await t.pg.query(
		`with system as (insert into vrata.realms (slug, display_name) values ('system', 'System') returning id)
     insert into vrata.users (id, realm_id, email) select $1, id, 'operator@example.test' from system`,
		[actor.adminId],
	);
	await makeOperator(t, actor.adminId);
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('the client of the console in the `system` realm', () => {
	let system: string;

	beforeAll(async () => {
		system = await t.scalar<string>(
			`select id as value from vrata.realms where slug = 'system'`,
		);
		await admin(() =>
			insertClient(t.db, keyring, {
				realmId: system,
				clientId: 'console',
				metadata: { client_name: 'Vrata Console' },
				secret: randomToken(),
				firstParty: true,
			}),
		);
	});

	it('SEC-API-02: nobody adds, changes or takes over a client there', async () => {
		const refused = { ok: false, reason: 'system_realm' };
		const stored = () => t.as('vrata_idp', () => findClient(t.db, keyring, system, 'console'));
		const before = await stored();
		expect(
			await admin(() =>
				createClient(t.db, keyring, system, { ...spec, clientId: 'site' }, actor),
			),
		).toEqual(refused);
		expect(await admin(() => updateClient(t.db, system, 'console', spec, actor))).toEqual(
			refused,
		);
		expect(
			await admin(() => rotateClientSecret(t.db, keyring, system, 'console', actor)),
		).toEqual(refused);
		expect(await lastAudit(system)).toMatchObject({
			action: 'client.secret_rotated',
			outcome: 'failure',
			details: { reason: 'system_realm' },
		});
		expect(await stored()).toEqual(before);
		expect(
			(await admin(() => listClients(t.db, system, { limit: 10 }))).map((c) => c.clientId),
		).toEqual(['console']);
	});

	it('is listed without pages', async () => {
		expect(await admin(() => getClient(t.db, system, 'console'))).toMatchObject({
			name: 'Vrata Console',
			verifyEmailUri: null,
			resetPasswordUri: null,
		});
	});
});

describe('clients', () => {
	beforeAll(async () => {
		const zoo = { ...spec, name: 'Zoo', clientId: 'zoo' };
		await admin(() => createClient(t.db, keyring, acme, zoo, actor));
	});

	it('creates a client: the secret is returned once and works in the idp', async () => {
		const created = await admin(() =>
			createClient(t.db, keyring, acme, { ...spec, clientId: 'shop' }, actor),
		);
		if (!created.ok) throw new Error('not created');
		expect(created.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(created.client).toMatchObject({ clientId: 'shop', ...spec });
		expect(created.client).not.toHaveProperty('secret');
		const stored = await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'shop'));
		expect(stored).toEqual({
			client_id: 'shop',
			client_name: 'Shop',
			client_secret: created.secret,
			first_party: false,
			link_pages: true,
		});
		// The pages too: whoever owns them gets one-time tokens.
		expect(await lastAudit(acme)).toMatchObject({
			action: 'client.created',
			outcome: 'success',
			actor_id: actor.adminId,
			target_id: 'shop',
			details: {
				verifyEmailUri: spec.verifyEmailUri,
				resetPasswordUri: spec.resetPasswordUri,
			},
		});
		expect(JSON.stringify(await lastAudit(acme))).not.toContain(created.secret);
	});

	it('refuses a taken client_id from any realm', async () => {
		const taken = await admin(() =>
			createClient(t.db, keyring, beta, { ...spec, clientId: 'zoo' }, actor),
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
		expect(next.map((c) => c.clientId)).toEqual(['zoo']);
		expect(await admin(() => listClients(t.db, beta, { limit: 10 }))).toEqual([]);
		expect(await admin(() => getClient(t.db, beta, 'shop'))).toBeUndefined();
		expect(await admin(() => getClient(t.db, acme, 'shop'))).toMatchObject({
			clientId: 'shop',
		});
	});

	it('one damaged client document does not hide the others', async () => {
		await t.pg.exec(`update vrata.oidc_clients set metadata = '[]' where id = 'zoo'`);
		const all = await admin(() => listClients(t.db, acme, { limit: 10 }));
		expect(all.map((c) => c.name)).toEqual(['Shop', 'zoo']);
	});

	it('SEC-API-06: changes name and pages, keeps the secret, audits what is new', async () => {
		const create = { ...spec, clientId: 'moving' };
		await admin(() => createClient(t.db, keyring, acme, create, actor));
		const stored = () => t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'moving'));
		const forWorker = (realmId: string, clientId: string) =>
			t.as('vrata_worker', () => findEmailLinkPages(t.db, realmId, clientId));
		const before = await stored();
		const change = {
			...spec,
			name: 'Shop 2',
			resetPasswordUri: 'https://new.example.test/reset',
		};
		expect(await admin(() => updateClient(t.db, acme, 'moving', change, actor))).toMatchObject({
			ok: true,
			client: { clientId: 'moving', ...change },
		});
		expect(await stored()).toEqual({ ...before, client_name: 'Shop 2' });
		expect(await lastAudit(acme)).toMatchObject({
			action: 'client.updated',
			outcome: 'success',
			details: { name: 'Shop 2', resetPasswordUri: change.resetPasswordUri },
		});
		// What is left out stays: a page that was open for a while must not bring back an old address.
		await admin(() => updateClient(t.db, acme, 'moving', { name: 'Shop 3' }, actor));
		expect(await lastAudit(acme)).toMatchObject({ details: { name: 'Shop 3' } });
		// The worker reads them when it sends the mail, and only inside the realm.
		expect(await forWorker(acme, 'moving')).toEqual({
			verifyEmailUri: spec.verifyEmailUri,
			resetPasswordUri: change.resetPasswordUri,
		});
		expect(await forWorker(beta, 'moving')).toBeUndefined();
		expect(await forWorker(acme, 'nobody')).toBeUndefined();

		expect(await admin(() => updateClient(t.db, beta, 'moving', spec, actor))).toEqual({
			ok: false,
			reason: 'not_found',
		});
		expect(await lastAudit(beta)).toMatchObject({
			action: 'client.updated',
			outcome: 'failure',
		});
	});

	it('SEC-API-02: saving a client drops protocol settings that an old one still has', async () => {
		await admin(() =>
			insertClient(t.db, keyring, {
				realmId: acme,
				clientId: 'old',
				metadata: { client_name: 'Old', grant_types: ['client_credentials'] },
				secret: randomToken(),
			}),
		);
		await admin(() => updateClient(t.db, acme, 'old', spec, actor));
		expect(
			await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'old')),
		).not.toHaveProperty('grant_types');
	});

	it('rotates the secret, in its own realm only', async () => {
		const create = { ...spec, clientId: 'rotating' };
		await admin(() => createClient(t.db, keyring, acme, create, actor));
		const stored = async () =>
			(await t.as('vrata_idp', () => findClient(t.db, keyring, acme, 'rotating')))
				?.client_secret;
		const before = await stored();
		const rotated = await admin(() =>
			rotateClientSecret(t.db, keyring, acme, 'rotating', actor),
		);
		if (!rotated.ok) throw new Error('not rotated');
		expect(rotated.secret).not.toBe(before);
		expect(await stored()).toBe(rotated.secret);
		expect(await lastAudit(acme)).toMatchObject({
			action: 'client.secret_rotated',
			outcome: 'success',
		});
		expect(
			await admin(() => rotateClientSecret(t.db, keyring, beta, 'rotating', actor)),
		).toEqual({ ok: false, reason: 'not_found' });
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
				targetId: 'rotating',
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

describe('changing a user (B3.3)', () => {
	const change = (id: string, input: Partial<Parameters<typeof updateUser>[3]>, realm = acme) =>
		admin(() =>
			updateUser(
				t.db,
				realm,
				id,
				{
					displayName: null,
					email: 'change@example.test',
					emailVerified: false,
					...input,
				},
				actor,
			),
		);
	const session = (id: string, realm = acme) =>
		t.as('vrata_idp', () =>
			createOidcPayloadStore(t.db, keyring, realm, 'Session').upsert(
				randomToken(),
				{ accountId: id, uid: randomToken() },
				600,
			),
		);
	const sessions = (id: string) =>
		t.scalar<number>(
			`select count(*)::int as value from vrata.oidc_payloads where account_id = $1`,
			[id],
		);
	const events = async (id: string) =>
		(
			await t.pg.query<{ type: string }>(
				`select type from vrata.domain_events where payload->>'userId' = $1 order by id`,
				[id],
			)
		).rows.map(({ type }) => type);
	const link = (id: string) =>
		t.as('vrata_worker', () =>
			mintEmailToken(
				t.db,
				acme,
				{ userId: id, email: 'somebody@example.test' },
				'reset_password',
			),
		);
	const links = (id: string) =>
		t.scalar<number>(
			`select count(*)::int as value from vrata.email_tokens where user_id = $1`,
			[id],
		);

	it('changes the name without signing the user out', async () => {
		const id = await user('change@example.test');
		await session(id);
		expect(await change(id, { displayName: 'Ada' })).toEqual({ ok: true });
		expect(await admin(() => getUser(t.db, acme, id))).toMatchObject({ displayName: 'Ada' });
		expect(await sessions(id)).toBe(1);
		expect((await lastAudit(acme))?.details).toEqual({ changed: ['displayName'] });
	});

	it('SEC-AUTH-06: a change of the name alone never brings back an older address', async () => {
		const id = await user('before@example.test');
		await change(id, { email: 'after@example.test', emailVerified: true });
		await session(id);
		await link(id);
		const rename = () => updateUser(t.db, acme, id, { displayName: 'Ada' }, actor);
		expect(await admin(rename)).toEqual({ ok: true });
		expect(await admin(() => getUser(t.db, acme, id))).toMatchObject({
			displayName: 'Ada',
			email: 'after@example.test',
			emailVerified: true,
		});
		expect([await sessions(id), await links(id)]).toEqual([1, 1]);
		expect((await lastAudit(acme))?.details).toEqual({ changed: ['displayName'] });
	});

	it('SEC-AUTH-06: a new address signs them out and voids links that were sent before', async () => {
		const id = await user('old@example.test');
		await session(id);
		await link(id);
		expect(await change(id, { email: 'new@example.test', emailVerified: true })).toEqual({
			ok: true,
		});
		expect(await admin(() => getUser(t.db, acme, id))).toMatchObject({
			email: 'new@example.test',
			emailVerified: true,
		});
		expect([await sessions(id), await links(id)]).toEqual([0, 0]);
		expect(await events(id)).toEqual(['session.revoked']);
		const audited = await lastAudit(acme);
		expect(audited?.details).toEqual({ changed: ['email', 'emailVerified'] });
		// SEC-DATA-03: which fields, not what is in them.
		expect(JSON.stringify(audited)).not.toContain('example.test');
	});

	it('refuses an address that is taken in the same organization, and changes nothing', async () => {
		await user('taken@example.test');
		const id = await user('mover@example.test');
		expect(await change(id, { displayName: 'X', email: 'TAKEN@example.test' })).toEqual({
			ok: false,
			reason: 'email_taken',
		});
		expect(await admin(() => getUser(t.db, acme, id))).toMatchObject({
			email: 'mover@example.test',
			displayName: null,
		});
		await user('elsewhere@example.test', beta);
		expect(await change(id, { email: 'elsewhere@example.test' })).toEqual({ ok: true });
	});

	it('SEC-AUTH-07: a new password ends every session and link, and the user hears about it', async () => {
		const id = await user('password@example.test');
		await session(id);
		await link(id);
		const hash = await hashPassword('a password for this test only');
		expect(await admin(() => setUserPassword(t.db, acme, id, hash, actor))).toEqual({
			ok: true,
			revoked: 1,
		});
		expect(
			await t.as('vrata_idp', () => findPasswordLogin(t.db, acme, 'password@example.test')),
		).toMatchObject({ hash });
		expect(await links(id)).toBe(0);
		expect(await events(id)).toEqual(['user.password_assigned', 'session.revoked']);
		expect(await lastAudit(acme)).toMatchObject({
			action: 'user.password_set',
			outcome: 'success',
			details: { revoked: 1 },
		});
		await expect(
			admin(() => setUserPassword(t.db, acme, id, 'plain text', actor)),
		).rejects.toThrow();
	});

	it('SEC-AUTH-12: confirming an address takes out whoever registered it before', async () => {
		const id = await user('squatted@example.test');
		const hash = await hashPassword('chosen by a stranger once');
		const has = async () => (await admin(() => getUser(t.db, acme, id)))?.hasPassword;
		await admin(() => setUserPassword(t.db, acme, id, hash, actor));
		await session(id);
		const confirmed = { email: 'squatted@example.test', emailVerified: true };
		expect(await change(id, confirmed)).toEqual({ ok: true });
		expect([await has(), await sessions(id)]).toEqual([false, 0]);
		// Once it is confirmed, a change of the name or the address leaves the password alone.
		await admin(() => setUserPassword(t.db, acme, id, hash, actor));
		expect(await change(id, { ...confirmed, email: 'owner@example.test' })).toEqual({
			ok: true,
		});
		expect(await has()).toBe(true);
	});

	it('SEC-DATA-05: the log says which credentials went with a confirmation', async () => {
		const id = await user('logged@example.test');
		const hash = await hashPassword('chosen by a stranger once');
		await admin(() => setUserPassword(t.db, acme, id, hash, actor));
		await change(id, { email: 'logged@example.test', emailVerified: true });
		expect(await lastAudit(acme)).toMatchObject({
			action: 'user.updated',
			details: { changed: ['emailVerified'], removed: ['password'] },
		});
	});

	it('SEC-AUTH-04: the word of an administrator does not prove an address', async () => {
		const id = await user('vouched@example.test');
		const proven = async () =>
			(await t.as('vrata_worker', () => findMailRecipient(t.db, acme, id)))?.addressProven;
		await change(id, { email: 'vouched@example.test', emailVerified: true });
		expect(await proven()).toBe(false);
		await t.pg.query(`update vrata.users set email_vouched = false where id = $1`, [id]);
		expect(await proven()).toBe(true);
		await change(id, { email: 'vouched@example.test', emailVerified: true, displayName: 'V' });
		expect(await proven()).toBe(true);
		const email = 'vouched-2@example.test';
		await change(id, { email, emailVerified: true });
		expect(await proven()).toBe(false);
		// The link of a mail does prove it.
		const token = await t.as('vrata_worker', () =>
			mintEmailToken(t.db, acme, { userId: id, email }, 'reset_password'),
		);
		const hash = await hashPassword('a password for this test only');
		const choose = () => Promise.resolve({ ok: true as const, hash });
		await t.as('vrata_idp', () => completePasswordReset(t.db, acme, token, choose));
		expect(await proven()).toBe(true);
	});

	it('SEC-ORG-04: changes nothing for who lost the right while the request was waiting', async () => {
		const id = await user('waiting@example.test');
		const forbidden = { ok: false, reason: 'forbidden' };
		const hash = await hashPassword('a password for this test only');
		const edit = { displayName: 'X', email: 'waiting@example.test', emailVerified: false };
		const lost = { adminId: await user('former@example.test', await realmOf('system')) };
		const owner: AvatarOwner = { type: 'user', id };
		await admin(() =>
			createClient(t.db, keyring, acme, { ...spec, clientId: 'waiting' }, actor),
		);
		for (const attempt of [
			() => updateUser(t.db, acme, id, edit, lost),
			() => setUserPassword(t.db, acme, id, hash, lost),
			() => removeUserFactors(t.db, acme, id, lost),
			() => setUserStatus(t.db, acme, id, 'disabled', lost),
			() => revokeUserSessions(t.db, acme, id, lost),
			() => setAvatar(t.db, acme, owner, null, lost),
			() => setAvatar(t.db, acme, { type: 'realm' }, null, lost),
			() => setAvatar(t.db, acme, { type: 'client', id: 'waiting' }, null, lost),
			() => createClient(t.db, keyring, acme, { ...spec, clientId: 'late' }, lost),
			() => updateClient(t.db, acme, 'waiting', spec, lost),
			() => rotateClientSecret(t.db, keyring, acme, 'waiting', lost),
		])
			expect(await admin<unknown>(attempt)).toEqual(forbidden);
		const input = { displayName: 'X', locale: 'en', registrationEnabled: true } as const;
		expect(await admin(() => updateRealm(t.db, acme, 'acme', input, lost))).toBe(false);
	});

	it('lets somebody rename themselves and nobody else', async () => {
		const system = await realmOf('system');
		const [me, other] = [
			await user('me@example.test', system),
			await user('other@example.test', system),
		];
		const rename = (id: string, adminId: string) =>
			admin(() => renameSelf(t.db, system, id, 'New', { adminId }));
		expect(await rename(me, me)).toEqual({ ok: true });
		expect(await rename(other, me)).toEqual({ ok: false, reason: 'forbidden' });
	});

	it('removes a second factor, with the failures that were counted for it', async () => {
		const id = await user('factor@example.test');
		await t.pg.query(
			`insert into vrata.totp_credentials (realm_id, user_id, secret_enc, confirmed_at) values ($1, $2, '\\x00', now())`,
			[acme, id],
		);
		await t.pg.query(
			`insert into vrata.mfa_failures (realm_id, user_id, window_started_at, failures) values ($1, $2, now(), 5)`,
			[acme, id],
		);
		expect((await admin(() => getUser(t.db, acme, id)))?.mfa).toBe(true);
		expect(await admin(() => removeUserFactors(t.db, acme, id, actor))).toMatchObject({
			ok: true,
		});
		expect((await admin(() => getUser(t.db, acme, id)))?.mfa).toBe(false);
		expect(
			await t.scalar(
				`select count(*)::int as value from vrata.mfa_failures where user_id = $1`,
				[id],
			),
		).toBe(0);
	});

	it('SEC-AUTH-11: nobody takes over an administrator: in `system` only the name changes', async () => {
		const system = await t.scalar<string>(
			`select id as value from vrata.realms where slug = 'system'`,
		);
		const id = await user('root@example.test', system);
		const hash = await hashPassword('a password for this test only');
		const forbidden = { ok: false, reason: 'forbidden' };
		const same = { email: 'root@example.test', emailVerified: false };
		expect(await change(id, { ...same, displayName: 'Root' }, system)).toEqual({ ok: true });
		expect(await change(id, { ...same, email: 'mine@example.test' }, system)).toEqual(
			forbidden,
		);
		expect(await change(id, { ...same, emailVerified: true }, system)).toEqual(forbidden);
		expect(await admin(() => setUserPassword(t.db, system, id, hash, actor))).toEqual(
			forbidden,
		);
		expect(await admin(() => removeUserFactors(t.db, system, id, actor))).toEqual(forbidden);
		// The database itself refuses, whatever admin-api asks for.
		expect(
			await admin(() =>
				t.pg.query(
					`select vrata.set_user_password($1, $2, $3) as a, vrata.remove_user_factors($1, $2) as b,
                  vrata.set_user_email($1, $2, 'mine@example.test', true) as c`,
					[system, id, hash],
				),
			).then(({ rows }) => rows),
		).toEqual([{ a: false, b: null, c: 'not_found' }]);
	});

	it('finds nobody of another organization', async () => {
		const id = await user('hidden@example.test', beta);
		const missing = { ok: false, reason: 'not_found' };
		const hash = await hashPassword('a password for this test only');
		expect(await change(id, {})).toEqual(missing);
		expect(await admin(() => setUserPassword(t.db, acme, id, hash, actor))).toEqual(missing);
		expect(await admin(() => removeUserFactors(t.db, acme, id, actor))).toEqual(missing);
	});
});

describe('changing an organization (B3.1)', () => {
	const input = { displayName: 'Acme 2', locale: 'cs', registrationEnabled: false } as const;

	it('changes name, language and registration, keeps the rest, and tells the idp', async () => {
		await t.pg.query(
			`update vrata.realms set settings = '{"mfa":{"required":true},"registration":{"enabled":true}}' where id = $1`,
			[acme],
		);
		expect(await admin(() => updateRealm(t.db, acme, 'acme', input, actor))).toBe(true);
		const { rows } = await t.pg.query(
			`select display_name, settings from vrata.realms where id = $1`,
			[acme],
		);
		expect(rows).toEqual([
			{
				display_name: 'Acme 2',
				settings: {
					mfa: { required: true },
					registration: { enabled: false },
					locale: 'cs',
				},
			},
		]);
		expect(await lastAudit(acme)).toMatchObject({ action: 'realm.updated', details: input });
		// What is left out stays.
		await admin(() => updateRealm(t.db, acme, 'acme', { locale: 'de' }, actor));
		const after = await t.pg.query<{ display_name: string; settings: object }>(
			`select display_name, settings from vrata.realms where id = $1`,
			[acme],
		);
		expect(after.rows[0]).toMatchObject({
			display_name: 'Acme 2',
			settings: { locale: 'de', registration: { enabled: false } },
		});
		expect(
			await t.scalar(
				`select payload->>'slug' as value from vrata.domain_events where type = 'realm.changed' order by id desc limit 1`,
			),
		).toBe('acme');
	});

	it('leaves the realm of the administrators alone', async () => {
		const system = await t.scalar<string>(
			`select id as value from vrata.realms where slug = 'system'`,
		);
		expect(await admin(() => updateRealm(t.db, system, 'system', input, actor))).toBe(false);
	});
});
