// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findAccount } from '../src/repositories/accounts.js';
import { createOidcPayloadStore, oidcIdHash } from '../src/repositories/oidc-payloads.js';
import { mintEmailToken } from '../src/repositories/email-tokens.js';
import { completePasswordReset, requestPasswordReset } from '../src/repositories/password-reset.js';
import { registerUser, verifyEmail } from '../src/repositories/registration.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
const kek = testKeyring();
let acme: string;
let beta: string;
const OLD = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$b2xkb2xkb2xk';
const NEW = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$bmV3bmV3bmV3';

const idp = <T>(work: () => Promise<T>) => t.as('vrata_idp', work);
const worker = <T>(work: () => Promise<T>) => t.as('vrata_worker', work);
const accept = () => Promise.resolve({ ok: true as const, hash: NEW });
const eventsOf = async (userId: string) =>
	(
		await t.pg.query<{ type: string }>(
			`select type from vrata.domain_events where payload->>'userId' = $1 order by id`,
			[userId],
		)
	).rows.map((row) => row.type);
const hashOf = (userId: string) =>
	t.scalar<string>(`select hash as value from vrata.password_credentials where user_id = $1`, [
		userId,
	]);

async function user(email: string, realmId = acme) {
	const { userId } = await idp(() => registerUser(t.db, { realmId, email, passwordHash: OLD }));
	return userId;
}

beforeAll(async () => {
	t = await createTestDatabase();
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

describe('requestPasswordReset', () => {
	it('emits user.password_reset_requested for an active user (any case of the e-mail)', async () => {
		const id = await user('req@example.test');
		await idp(() =>
			requestPasswordReset(t.db, acme, 'REQ@example.test', { ip: '203.0.113.5' }),
		);
		expect(await eventsOf(id)).toContain('user.password_reset_requested');
	});

	it('SEC-AUTH-03: unknown and disabled addresses only leave a failure audit event, without the e-mail', async () => {
		const id = await user('off@example.test');
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [id]);
		await idp(() => requestPasswordReset(t.db, acme, 'off@example.test'));
		await idp(() => requestPasswordReset(t.db, acme, 'ghost@example.test'));
		expect(await eventsOf(id)).not.toContain('user.password_reset_requested');
		const rows = (
			await t.pg.query<{ outcome: string; details: unknown }>(
				`select outcome, details from vrata.audit_events where action = 'user.password_reset_requested' and outcome = 'failure' order by id`,
			)
		).rows;
		expect(rows.map((row) => row.details)).toEqual([
			{ reason: 'disabled' },
			{ reason: 'unknown_account' },
		]);
		expect(JSON.stringify(rows)).not.toContain('ghost@example.test');
	});
});

describe('completePasswordReset', () => {
	it('SEC-AUTH-07: changes the password and revokes every session, grant and token of the user only', async () => {
		const id = await user('reset@example.test');
		const other = await user('other@example.test');
		const store = (model: string) => createOidcPayloadStore(t.db, kek, acme, model);
		await idp(async () => {
			await store('Session').upsert('s1', { accountId: id, loginTs: 1 }, 600);
			await store('Grant').upsert('g1', { accountId: id }, 600);
			await store('RefreshToken').upsert('r1', { accountId: id, grantId: 'g1' }, 600);
			await store('AccessToken').upsert('a1', { accountId: id, grantId: 'g1' }, 600);
			await store('Session').upsert('s2', { accountId: other, loginTs: 1 }, 600);
		});
		const token = await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
		const before = Date.now() - 1_000; // the database has its own clock
		const seen: (string | undefined)[] = [];
		const result = await idp(() =>
			completePasswordReset(t.db, acme, token, (current) => {
				seen.push(current);
				return accept();
			}),
		);
		expect(result).toEqual({ ok: true, userId: id });
		expect(seen).toEqual([OLD]);
		expect(await hashOf(id)).toBe(NEW);
		expect(
			(
				await t.pg.query<{ id: string }>(`select id from vrata.oidc_payloads order by id`)
			).rows.map((row) => row.id),
		).toEqual([oidcIdHash('s2')]);
		expect(await eventsOf(id)).toEqual(
			expect.arrayContaining(['user.password_changed', 'session.revoked']),
		);
		expect(
			await t.scalar<boolean>(
				`select email_verified_at is not null as value from vrata.users where id = $1`,
				[id],
			),
		).toBe(true);
		// Sign-ins made before the reset are void even if their session row comes back.
		const account = await idp(() => findAccount(t.db, acme, id));
		expect(account?.sessionsRevokedAt?.getTime()).toBeGreaterThanOrEqual(before);
		expect((await idp(() => findAccount(t.db, acme, other)))?.sessionsRevokedAt).toBeNull();
		// SEC-AUTH-06: single use.
		expect(await idp(() => completePasswordReset(t.db, acme, token, accept))).toEqual({
			ok: false,
			reason: 'invalid_token',
		});
	});

	it('a refused password rolls back: nothing changes and the token still works', async () => {
		const id = await user('same@example.test');
		const token = await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
		expect(
			await idp(() =>
				completePasswordReset(t.db, acme, token, () =>
					Promise.resolve({ ok: false, reason: 'same_as_previous' }),
				),
			),
		).toEqual({ ok: false, reason: 'same_as_previous' });
		expect(await hashOf(id)).toBe(OLD);
		expect(await eventsOf(id)).not.toContain('user.password_changed');
		expect((await idp(() => findAccount(t.db, acme, id)))?.sessionsRevokedAt).toBeNull();
		expect(await idp(() => completePasswordReset(t.db, acme, token, accept))).toEqual({
			ok: true,
			userId: id,
		});
	});

	it('SEC-AUTH-06: refuses expired, verification, foreign-realm and disabled-user tokens', async () => {
		const id = await user('bad@example.test');
		const reset = await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
		const verify = await worker(() => mintEmailToken(t.db, acme, id, 'verify_email'));
		const later = new Date(Date.now() + 31 * 60_000);
		const refused = { ok: false, reason: 'invalid_token' };
		expect(
			await idp(() => completePasswordReset(t.db, acme, reset, accept, {}, later)),
		).toEqual(refused);
		expect(await idp(() => completePasswordReset(t.db, acme, verify, accept))).toEqual(refused);
		expect(await idp(() => completePasswordReset(t.db, beta, reset, accept))).toEqual(refused);
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [id]);
		expect(await idp(() => completePasswordReset(t.db, acme, reset, accept))).toEqual(refused);
		expect(await hashOf(id)).toBe(OLD);
	});

	it('SEC-AUTH-06: voids every other reset link of the user, but no verification link', async () => {
		const id = await user('links@example.test');
		const first = await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
		const verify = await worker(() => mintEmailToken(t.db, acme, id, 'verify_email'));
		// A second valid link, as two workers minting at the same moment used to leave.
		const second = 'B'.repeat(43);
		await t.pg.query(
			`insert into vrata.email_tokens (realm_id, user_id, purpose, token_hash, expires_at)
       values ((select realm_id from vrata.users where id = $1), $1, 'reset_password', sha256(convert_to($2, 'UTF8')), now() + interval '30 min')`,
			[id, second],
		);
		expect(await idp(() => completePasswordReset(t.db, acme, first, accept))).toMatchObject({
			ok: true,
		});
		expect(await idp(() => completePasswordReset(t.db, acme, second, accept))).toEqual({
			ok: false,
			reason: 'invalid_token',
		});
		expect(
			await idp(() => verifyEmail(t.db, acme, verify, () => Promise.resolve(true))),
		).toMatchObject({ ok: true });
	});

	it('SEC-AUTH-12: a reset drops the factors of an unverified address, and only of those', async () => {
		const factorsOf = (id: string) =>
			t.scalar<number>(
				`select ((select count(*) from vrata.totp_credentials where user_id = $1)
             + (select count(*) from vrata.mfa_failures where user_id = $1))::int as value`,
				[id],
			);
		const prepare = async (email: string, verified: boolean) => {
			const id = await user(email);
			await t.pg.query(
				`insert into vrata.totp_credentials (user_id, realm_id, secret_enc, confirmed_at)
             values ($1, $2, '\\x00', now())`,
				[id, acme],
			);
			await t.pg.query(
				`insert into vrata.mfa_failures (user_id, realm_id, window_started_at, failures)
             values ($1, $2, now(), 5)`,
				[id, acme],
			);
			if (verified) {
				await t.pg.query(`update vrata.users set email_verified_at = now() where id = $1`, [
					id,
				]);
			}
			const token = await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
			const result = await idp(() => completePasswordReset(t.db, acme, token, accept));
			expect(result.ok).toBe(true);
			return id;
		};
		expect(await factorsOf(await prepare('squatted@example.test', false))).toBe(0);
		expect(await factorsOf(await prepare('settled@example.test', true))).toBe(2);
	});

	it('a newer request invalidates the older link', async () => {
		const id = await user('twice@example.test');
		const first = await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
		await worker(() => mintEmailToken(t.db, acme, id, 'reset_password'));
		expect(await idp(() => completePasswordReset(t.db, acme, first, accept))).toEqual({
			ok: false,
			reason: 'invalid_token',
		});
	});
});
