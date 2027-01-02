// SPDX-License-Identifier: Apache-2.0
// SEC-AUTH-11: an administrator who lost everything starts over, and nobody who still has a part of
// the old credentials gets in before them.

import { randomToken, totpCode, totpStep } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recoverAdmin } from '../src/repositories/admin-recovery.js';
import { signInRevoked } from '../src/repositories/accounts.js';
import { bootstrapOwner } from '../src/repositories/bootstrap.js';
import { findPasswordLogin } from '../src/repositories/credentials.js';
import { mintEmailToken } from '../src/repositories/email-tokens.js';
import { createOidcPayloadStore } from '../src/repositories/oidc-payloads.js';
import { completePasswordReset } from '../src/repositories/password-reset.js';
import { attemptTotp, hasConfirmedTotp, startTotpEnrollment } from '../src/repositories/totp.js';
import { testKeyring } from './keyring.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

const kek = testKeyring();
const hash = (name: string) => `$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$${name}`;
const seconds = () => Math.floor(Date.now() / 1000);
let t: TestDatabase;
let system = '';
let owner = '';

const idp = <T>(work: () => Promise<T>) => t.as('vrata_idp', work);
const recover = (email: string) => t.as('vrata_owner', () => recoverAdmin(t.db, email));
const setPassword = (token: string, value: string) =>
	idp(() =>
		completePasswordReset(t.db, system, token, () =>
			Promise.resolve({ ok: true, hash: hash(value) }),
		),
	);
const login = () => idp(() => findPasswordLogin(t.db, system, 'root@example.test'));

async function enrol(): Promise<void> {
	const seed = new Uint8Array(20).fill(9);
	const signedInAt = seconds() + 5;
	await idp(() => startTotpEnrollment(t.db, kek, system, owner, seed, signedInAt));
	const code = totpCode(seed, totpStep(new Date()));
	expect(await idp(() => attemptTotp(t.db, kek, system, owner, code, signedInAt))).toEqual({
		ok: true,
		enrolled: true,
	});
}

beforeAll(async () => {
	t = await createTestDatabase();
	const first = await t.as('vrata_admin', () => bootstrapOwner(t.db, 'root@example.test'));
	if (!first.ok) throw new Error('refused');
	owner = first.userId;
	system = await t.scalar<string>(`select id as value from vrata.realms where slug = 'system'`);
	await setPassword(first.token, 'first');
	await enrol();
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('SEC-AUTH-11: recoverAdmin', () => {
	it('removes password, factor, sessions and older links at once, then starts over', async () => {
		const sessions = () => createOidcPayloadStore(t.db, kek, system, 'Session');
		await idp(() => sessions().upsert('s1', { accountId: owner, loginTs: 1 }, 600));
		const stolen = await t.as('vrata_worker', () =>
			mintEmailToken(
				t.db,
				system,
				{ userId: owner, email: 'root@example.test' },
				'reset_password',
			),
		);
		const before = seconds() - 1;

		const result = await recover('ROOT@example.test');
		if (!result.ok) throw new Error('refused');

		expect(await login()).toBeUndefined();
		expect(await idp(() => hasConfirmedTotp(t.db, system, owner))).toBe(false);
		expect(await idp(() => sessions().find('s1'))).toBeUndefined();
		const revokedAt = await t.scalar<Date>(
			'select sessions_revoked_at as value from vrata.users where id = $1',
			[owner],
		);
		expect(signInRevoked(revokedAt, before)).toBe(true);
		// A sign-in from before cannot enrol a phone of its own.
		expect(
			await idp(() =>
				startTotpEnrollment(t.db, kek, system, owner, new Uint8Array(20).fill(1), before),
			),
		).toEqual({ ok: false, reason: 'revoked' });
		expect(await setPassword(stolen, 'thief')).toEqual({ ok: false, reason: 'invalid_token' });

		expect(await setPassword(result.token, 'second')).toMatchObject({ ok: true });
		expect((await login())?.hash).toBe(hash('second'));
		expect(await setPassword(result.token, 'again')).toMatchObject({ ok: false });
		// The system realm asks for a factor at the next sign-in, because there is none.
		expect(await idp(() => hasConfirmedTotp(t.db, system, owner))).toBe(false);
	});

	it('gives a link for 24 hours and stores only its hash', async () => {
		const result = await recover('root@example.test');
		if (!result.ok) throw new Error('refused');
		const rows = await t.pg.query<{ hours: number; right: boolean }>(
			`select round(extract(epoch from expires_at - now()) / 3600)::int as hours,
              token_hash = sha256(convert_to($1, 'UTF8')) as right
         from vrata.email_tokens where user_id = $2`,
			[result.token, owner],
		);
		expect(rows.rows).toEqual([{ hours: 24, right: true }]);
	});

	it('SEC-DATA-05: is audited, without the token and without an unknown address', async () => {
		const result = await recover('root@example.test');
		await recover('nobody@example.test');
		const events = await t.pg.query<{ outcome: string }>(
			`select actor_id, outcome, target_id, details from vrata.audit_events
        where action = 'admin.recovered' order by chain_seq desc limit 2`,
		);
		expect(events.rows).toMatchObject([
			{ actor_id: 'cli', outcome: 'failure', target_id: null },
			{ actor_id: 'cli', outcome: 'success', target_id: owner },
		]);
		const text = JSON.stringify(events.rows);
		expect(text).not.toContain('nobody');
		expect(text).not.toContain(result.ok ? result.token : randomToken());
	});

	it('refuses whoever is not an active administrator', async () => {
		const user = (email: string, realm: string, status = 'active') =>
			t.pg.query(`insert into vrata.users (realm_id, email, status) values ($1, $2, $3)`, [
				realm,
				email,
				status,
			]);
		const other = await t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ('other', 'O') returning id as value`,
		);
		await user('customer@example.test', other);
		await user('no-role@example.test', system);
		for (const email of [
			'customer@example.test',
			'no-role@example.test',
			'nobody@example.test',
		]) {
			expect(await recover(email)).toEqual({ ok: false });
		}
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [owner]);
		expect(await recover('root@example.test')).toEqual({ ok: false });
		// ADR-0024: whoever works in an organization, and what a thief sent in their name.
		await t.pg.query(
			`with person as (select id from vrata.users where email = 'no-role@example.test'),
            member as (insert into vrata.realm_members (realm_id, user_id, role)
                       select $1, id, 'owner' from person)
       insert into vrata.realm_invitations (realm_id, email, role, invited_by, expires_at)
       select $1, 'thief@example.test', 'owner', id, now() + interval '1 day' from person`,
			[other],
		);
		expect(await recover('no-role@example.test')).toMatchObject({ ok: true });
		expect(await t.scalar(`select status as value from vrata.realm_invitations`)).toBe(
			'withdrawn',
		);
		await t.pg.query(`update vrata.users set status = 'active' where id = $1`, [owner]);
	});

	it('SEC-DATA-02: no service role can take over an administrator', async () => {
		const before = await t.scalar<number>(
			'select count(*)::int as value from vrata.email_tokens where user_id = $1',
			[owner],
		);
		for (const role of ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const) {
			await expect(
				t.as(role, () => recoverAdmin(t.db, 'root@example.test')),
			).rejects.toThrow();
		}
		expect(
			await t.scalar<number>(
				'select count(*)::int as value from vrata.email_tokens where user_id = $1',
				[owner],
			),
		).toBe(before);
	});
});
