// SPDX-License-Identifier: Apache-2.0
import {
	generateTotpSecret,
	parseKeyring,
	randomToken,
	totpCode,
	totpStep,
	type Keyring,
} from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerUser } from '../src/repositories/registration.js';
import { attemptTotp, hasConfirmedTotp, startTotpEnrollment } from '../src/repositories/totp.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let keyring: Keyring;
let acme: string;
let beta: string;
const HASH = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$aGFzaGhhc2g';
const now = new Date('2026-06-01T12:00:00Z');
/** `loginTs` of the first step. */
const SIGNED_IN = Math.floor(now.getTime() / 1000);
const later = (ms: number) => new Date(now.getTime() + ms);

const idp = <T>(work: () => Promise<T>) => t.as('vrata_idp', work);

async function user(email: string) {
	return (await idp(() => registerUser(t.db, { realmId: acme, email, passwordHash: HASH })))
		.userId;
}

/** Enrolls and confirms a factor; returns its secret. */
async function enrolled(userId: string) {
	const secret = generateTotpSecret();
	await idp(() => startTotpEnrollment(t.db, keyring, acme, userId, secret, SIGNED_IN));
	const step = totpStep(now) - 1;
	expect(
		await idp(() =>
			attemptTotp(t.db, keyring, acme, userId, totpCode(secret, step), SIGNED_IN, { now }),
		),
	).toEqual({
		ok: true,
		enrolled: true,
	});
	return secret;
}

const audit = async (userId: string) =>
	(
		await t.pg.query<{ action: string; outcome: string; details: { reason?: string } }>(
			`select action, outcome, details from vrata.audit_events
       where target_id = $1 and action like 'user.mfa%' order by id`,
			[userId],
		)
	).rows.map(
		(row) =>
			`${row.action}:${row.outcome}${row.details.reason ? `:${row.details.reason}` : ''}`,
	);

beforeAll(async () => {
	t = await createTestDatabase();
	keyring = parseKeyring(`${Buffer.from(randomToken(32), 'base64url').toString('base64')}\n`);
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

describe('SEC-AUTH-07: a sign-in whose sessions were revoked', () => {
	const revokeAt = (id: string, seconds: number) =>
		t.pg.query(`update vrata.users set sessions_revoked_at = to_timestamp($2) where id = $1`, [
			id,
			seconds,
		]);
	const factors = (id: string) =>
		t.scalar<number>(
			`select count(*)::int as value from vrata.totp_credentials
        where user_id = $1 and confirmed_at is not null`,
			[id],
		);

	it('cannot start or confirm a second factor; a later sign-in can', async () => {
		const id = await user('revoked@example.test');
		const secret = generateTotpSecret();
		const start = (signedInAt: number) =>
			idp(() => startTotpEnrollment(t.db, keyring, acme, id, secret, signedInAt));
		const attempt = (signedInAt: number) =>
			idp(() =>
				attemptTotp(t.db, keyring, acme, id, totpCode(secret, totpStep(now)), signedInAt, {
					now,
				}),
			);
		// Started in time, revoked before the first code.
		expect(await start(SIGNED_IN)).toEqual({ ok: true });
		await revokeAt(id, SIGNED_IN + 0.4);
		expect(await attempt(SIGNED_IN)).toEqual({ ok: false, reason: 'revoked' });
		expect(await start(SIGNED_IN)).toEqual({ ok: false, reason: 'revoked' });
		expect(await factors(id)).toBe(0);
		expect(await audit(id)).toEqual(['user.mfa_verified:failure:revoked']);

		expect(await attempt(SIGNED_IN + 1)).toEqual({ ok: true, enrolled: true });
		expect(await factors(id)).toBe(1);
	});
});

describe('enrollment', () => {
	it('a pending factor counts only after its first valid code, which emits user.mfa_enrolled', async () => {
		const id = await user('enroll@example.test');
		const secret = generateTotpSecret();
		expect(
			await idp(() => startTotpEnrollment(t.db, keyring, acme, id, secret, SIGNED_IN)),
		).toEqual({
			ok: true,
		});
		expect(await idp(() => hasConfirmedTotp(t.db, acme, id))).toBe(false);
		expect(
			await idp(() =>
				attemptTotp(t.db, keyring, acme, id, totpCode(secret, totpStep(now)), SIGNED_IN, {
					now,
				}),
			),
		).toEqual({
			ok: true,
			enrolled: true,
		});
		expect(await idp(() => hasConfirmedTotp(t.db, acme, id))).toBe(true);
		expect(await idp(() => hasConfirmedTotp(t.db, beta, id))).toBe(false);
		expect(
			await t.scalar<string>(
				`select type as value from vrata.domain_events where payload->>'userId' = $1 and type like 'user.mfa%'`,
				[id],
			),
		).toBe('user.mfa_enrolled');
		expect(await audit(id)).toEqual(['user.mfa_enrolled:success']);
	});

	it('stores the seed encrypted and only once a user has no confirmed factor', async () => {
		const id = await user('seed@example.test');
		const secret = generateTotpSecret();
		await idp(() => startTotpEnrollment(t.db, keyring, acme, id, secret, SIGNED_IN));
		// A second start replaces the pending factor instead of adding one.
		await idp(() =>
			startTotpEnrollment(t.db, keyring, acme, id, generateTotpSecret(), SIGNED_IN),
		);
		expect(
			await t.scalar<number>(
				`select count(*)::int as value from vrata.totp_credentials where user_id = $1`,
				[id],
			),
		).toBe(1);
		const stored = await t.scalar<Uint8Array>(
			`select secret_enc as value from vrata.totp_credentials where user_id = $1`,
			[id],
		);
		expect(Buffer.from(stored).includes(Buffer.from(secret))).toBe(false);
		// The replaced seed no longer works.
		expect(
			await idp(() =>
				attemptTotp(t.db, keyring, acme, id, totpCode(secret, totpStep(now)), SIGNED_IN, {
					now,
				}),
			),
		).toEqual({
			ok: false,
			reason: 'invalid_code',
		});

		const done = await user('done@example.test');
		await enrolled(done);
		expect(
			await idp(() =>
				startTotpEnrollment(t.db, keyring, acme, done, generateTotpSecret(), SIGNED_IN),
			),
		).toEqual({
			ok: false,
			reason: 'already_enrolled',
		});
		expect(
			await idp(() =>
				startTotpEnrollment(t.db, keyring, beta, done, generateTotpSecret(), SIGNED_IN),
			),
		).toEqual({
			ok: false,
			reason: 'unknown_user',
		});
	});
});

describe('attemptTotp', () => {
	it('SEC-AUTH-08: a code cannot be used twice, nor an older step after a newer one', async () => {
		const id = await user('replay@example.test');
		const secret = await enrolled(id);
		const step = totpStep(now);
		const code = totpCode(secret, step);
		expect(
			await idp(() => attemptTotp(t.db, keyring, acme, id, code, SIGNED_IN, { now })),
		).toEqual({
			ok: true,
			enrolled: false,
		});
		expect(
			await idp(() => attemptTotp(t.db, keyring, acme, id, code, SIGNED_IN, { now })),
		).toEqual({
			ok: false,
			reason: 'invalid_code',
		});
		// step - 1 was used at enrollment; step is used now; step + 1 is still fresh.
		expect(
			await idp(() =>
				attemptTotp(t.db, keyring, acme, id, totpCode(secret, step + 1), SIGNED_IN, {
					now,
				}),
			),
		).toEqual({
			ok: true,
			enrolled: false,
		});
		expect(await audit(id)).toEqual([
			'user.mfa_enrolled:success',
			'user.mfa_verified:success',
			'user.mfa_verified:failure:invalid_code',
			'user.mfa_verified:success',
		]);
	});

	it('SEC-AUTH-08: 5 failures in 15 minutes lock the factor, even for the right code, until the window ends', async () => {
		const id = await user('brute@example.test');
		const secret = await enrolled(id);
		for (let i = 0; i < 5; i += 1) {
			expect(
				await idp(() =>
					attemptTotp(t.db, keyring, acme, id, '000000', SIGNED_IN, { now: later(i) }),
				),
			).toMatchObject({ ok: false });
		}
		const right = totpCode(secret, totpStep(later(60_000)));
		expect(
			await idp(() =>
				attemptTotp(t.db, keyring, acme, id, right, SIGNED_IN, { now: later(60_000) }),
			),
		).toEqual({
			ok: false,
			reason: 'rate_limited',
			// The window began with the first wrong code, a minute ago.
			retryAfterSeconds: 14 * 60,
		});
		const after = later(15 * 60_000);
		expect(
			await idp(() =>
				attemptTotp(t.db, keyring, acme, id, totpCode(secret, totpStep(after)), SIGNED_IN, {
					now: after,
				}),
			),
		).toEqual({
			ok: true,
			enrolled: false,
		});
		// Success clears the counter.
		expect(
			await t.scalar<number>(
				`select count(*)::int as value from vrata.mfa_failures where user_id = $1`,
				[id],
			),
		).toBe(0);
		expect((await audit(id)).filter((entry) => entry.endsWith('rate_limited'))).toHaveLength(1);
	});

	it('SEC-AUTH-08: overlapping attempts each count (the failure row exists before it is locked)', async () => {
		const id = await user('burst@example.test');
		await enrolled(id);
		// PGlite has one connection, so this cannot show real parallelism (that is in
		// integration/concurrency.test.ts); it pins that a burst after a success is still counted in full.
		const burst = await Promise.all(
			Array.from({ length: 5 }, (_, i) =>
				idp(() =>
					attemptTotp(t.db, keyring, acme, id, '000000', SIGNED_IN, { now: later(i) }),
				),
			),
		);
		expect(burst.every((result) => !result.ok)).toBe(true);
		expect(
			await t.scalar<number>(
				`select failures as value from vrata.mfa_failures where user_id = $1`,
				[id],
			),
		).toBe(5);
		expect(
			await idp(() =>
				attemptTotp(t.db, keyring, acme, id, '000000', SIGNED_IN, { now: later(10) }),
			),
		).toMatchObject({ ok: false, reason: 'rate_limited' });
	});

	it('SEC-API-05: the audit event names the site that sent the address', async () => {
		const id = await user('site@example.test');
		await enrolled(id);
		const request = { ip: '203.0.113.7', headlessClientId: 'shop' };
		await idp(() =>
			attemptTotp(t.db, keyring, acme, id, '000000', SIGNED_IN, { now, request }),
		);
		const { rows } = await t.pg.query(
			`select host(ip) as ip, details from vrata.audit_events
       where target_id = $1 and action = 'user.mfa_verified'`,
			[id],
		);
		expect(rows).toEqual([
			{
				ip: '203.0.113.7',
				details: {
					method: 'totp',
					client_id: 'shop',
					headless: true,
					reason: 'invalid_code',
				},
			},
		]);
	});

	it('refuses users without a factor, of another realm, or disabled', async () => {
		const id = await user('none@example.test');
		expect(
			await idp(() => attemptTotp(t.db, keyring, acme, id, '123456', SIGNED_IN, { now })),
		).toEqual({
			ok: false,
			reason: 'not_enrolled',
		});
		const other = await user('elsewhere@example.test');
		const secret = await enrolled(other);
		const code = totpCode(secret, totpStep(now) + 1);
		expect(
			await idp(() => attemptTotp(t.db, keyring, beta, other, code, SIGNED_IN, { now })),
		).toEqual({
			ok: false,
			reason: 'not_enrolled',
		});
		await t.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [other]);
		expect(
			await idp(() => attemptTotp(t.db, keyring, acme, other, code, SIGNED_IN, { now })),
		).toEqual({
			ok: false,
			reason: 'not_enrolled',
		});
	});
});
