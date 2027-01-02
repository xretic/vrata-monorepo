// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mintEmailToken } from '../src/repositories/email-tokens.js';
import { requestPasswordReset } from '../src/repositories/password-reset.js';
import { registerUser, verifyEmail } from '../src/repositories/registration.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let acme: string;
let beta: string;
const HASH = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$aGFzaGhhc2g';
/** Stands for argon2: right for whoever knows the password behind HASH. */
const knows = (hash: string | undefined) => Promise.resolve(hash === HASH);
const invalid = { ok: false, reason: 'invalid_token' };

const idp = <T>(work: () => Promise<T>) => t.as('vrata_idp', work);
const events = async (userId: string) =>
	(
		await t.pg.query<{ type: string }>(
			`select type from vrata.domain_events where payload->>'userId' = $1 order by id`,
			[userId],
		)
	).rows.map((row) => row.type);
const audit = async (userId: string) =>
	(
		await t.pg.query<{ action: string; outcome: string }>(
			`select action, outcome from vrata.audit_events where target_id = $1 order by id`,
			[userId],
		)
	).rows;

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

describe('registerUser', () => {
	it('creates an unverified user with a password and requests a verification mail', async () => {
		const result = await idp(() =>
			registerUser(t.db, {
				realmId: acme,
				email: 'new@example.test',
				passwordHash: HASH,
				ip: '203.0.113.9',
			}),
		);
		expect(result.created).toBe(true);
		expect(await events(result.userId)).toEqual([
			'user.created',
			'user.verification_requested',
		]);
		expect(await audit(result.userId)).toEqual([
			{ action: 'user.registered', outcome: 'success' },
		]);
		expect(
			await t.scalar<boolean>(
				`select email_verified_at is null as value from vrata.users where id = $1`,
				[result.userId],
			),
		).toBe(true);
	});

	it('SEC-API-05: the audit events name the site that sent the address', async () => {
		const site = { ip: '203.0.113.7', headlessClientId: 'shop' };
		const input = { realmId: acme, email: 'site@example.test', passwordHash: HASH, ...site };
		const { userId } = await idp(() => registerUser(t.db, input));
		await idp(() => registerUser(t.db, input));
		const token = await t.as('vrata_worker', () =>
			mintEmailToken(t.db, acme, { userId, email: 'site@example.test' }, 'verify_email'),
		);
		await idp(() => verifyEmail(t.db, acme, token, () => Promise.resolve(false), site));
		await idp(() => verifyEmail(t.db, acme, token, knows, site));
		await idp(() => requestPasswordReset(t.db, acme, 'site@example.test', site));
		await idp(() => requestPasswordReset(t.db, acme, 'ghost@example.test', site));
		const { rows } = await t.pg.query<{ details: unknown }>(
			`select details from vrata.audit_events where ip = '203.0.113.7' order by id`,
		);
		// SEC-API-06: the mails with a link are for this site; the event says no more than its name.
		const mails = await t.pg.query(
			`select type, payload from vrata.domain_events
       where payload->>'userId' = $1 and payload ? 'clientId' order by id`,
			[userId],
		);
		expect(mails.rows).toEqual([
			{ type: 'user.verification_requested', payload: { userId, clientId: 'shop' } },
			{ type: 'user.password_reset_requested', payload: { userId, clientId: 'shop' } },
		]);
		const from = { client_id: 'shop', headless: true };
		expect(rows.map((row) => row.details)).toEqual([
			{ method: 'password', ...from },
			{ reason: 'email_taken', ...from },
			{ reason: 'wrong_password', ...from },
			from,
			from,
			{ reason: 'unknown_account', ...from },
		]);
	});

	it('SEC-AUTH-03: a taken e-mail (any case) only notifies its owner and changes nothing', async () => {
		const first = await idp(() =>
			registerUser(t.db, { realmId: acme, email: 'ada@example.test', passwordHash: HASH }),
		);
		const again = await idp(() =>
			registerUser(t.db, {
				realmId: acme,
				email: 'ADA@example.test',
				passwordHash: `${HASH}x`,
			}),
		);
		expect(again).toEqual({ created: false, userId: first.userId });
		expect(await events(first.userId)).toEqual([
			'user.created',
			'user.verification_requested',
			'user.registration_attempted',
		]);
		expect(await audit(first.userId)).toEqual([
			{ action: 'user.registered', outcome: 'success' },
			{ action: 'user.registration_attempted', outcome: 'failure' },
		]);
		expect(
			await t.scalar<string>(
				`select hash as value from vrata.password_credentials where user_id = $1`,
				[first.userId],
			),
		).toBe(HASH);
	});

	it('keeps realms apart: the same e-mail registers separately in another realm', async () => {
		const other = await idp(() =>
			registerUser(t.db, { realmId: beta, email: 'ada@example.test', passwordHash: HASH }),
		);
		expect(other.created).toBe(true);
	});
});

describe('verifyEmail', () => {
	it('SEC-AUTH-06: verifies once with a valid token, then the token is spent', async () => {
		const { userId } = await idp(() =>
			registerUser(t.db, { realmId: acme, email: 'v@example.test', passwordHash: HASH }),
		);
		const token = await t.as('vrata_worker', () =>
			mintEmailToken(t.db, acme, { userId, email: 'v@example.test' }, 'verify_email'),
		);
		expect(await idp(() => verifyEmail(t.db, acme, token, knows))).toEqual({
			ok: true,
			userId,
		});
		expect(await idp(() => verifyEmail(t.db, acme, token, knows))).toEqual(invalid);
		expect(await events(userId)).toContain('user.email_verified');
		expect(
			await t.scalar<boolean>(
				`select email_verified_at is not null as value from vrata.users where id = $1`,
				[userId],
			),
		).toBe(true);
	});

	it('refuses expired, malformed and foreign-realm tokens; a foreign-realm token stays usable', async () => {
		const { userId } = await idp(() =>
			registerUser(t.db, { realmId: acme, email: 'w@example.test', passwordHash: HASH }),
		);
		const token = await t.as('vrata_worker', () =>
			mintEmailToken(t.db, acme, { userId, email: 'w@example.test' }, 'verify_email'),
		);
		expect(
			await idp(() =>
				verifyEmail(t.db, acme, token, knows, {}, new Date(Date.now() + 25 * 3_600_000)),
			),
		).toEqual(invalid);
		expect(await idp(() => verifyEmail(t.db, acme, 'not-a-token', knows))).toEqual(invalid);
		// Nor for a disabled account; the token survives until the account is enabled again.
		const setStatus = (status: string) =>
			t.pg.query('update vrata.users set status = $1 where id = $2', [status, userId]);
		await setStatus('disabled');
		expect(await idp(() => verifyEmail(t.db, acme, token, knows))).toEqual(invalid);
		await setStatus('active');
		expect(await idp(() => verifyEmail(t.db, beta, token, knows))).toEqual(invalid);
		expect(await idp(() => verifyEmail(t.db, acme, token, knows))).toEqual({
			ok: true,
			userId,
		});
	});

	it('SEC-AUTH-12: whoever opens the link must know the password chosen at registration', async () => {
		const { userId } = await idp(() =>
			registerUser(t.db, { realmId: acme, email: 'x@example.test', passwordHash: HASH }),
		);
		const token = await t.as('vrata_worker', () =>
			mintEmailToken(t.db, acme, { userId, email: 'x@example.test' }, 'verify_email'),
		);
		const stranger = () => Promise.resolve(false);
		expect(
			await idp(() => verifyEmail(t.db, acme, token, stranger, { ip: '203.0.113.7' })),
		).toEqual({ ok: false, reason: 'wrong_password' });
		expect(
			await t.scalar<boolean>(
				`select email_verified_at is null as value from vrata.users where id = $1`,
				[userId],
			),
		).toBe(true);
		expect(await events(userId)).not.toContain('user.email_verified');
		expect((await audit(userId)).at(-1)).toEqual({
			action: 'user.email_verified',
			outcome: 'failure',
		});
		// The link still works for the person who registered.
		expect(await idp(() => verifyEmail(t.db, acme, token, knows))).toEqual({
			ok: true,
			userId,
		});
	});

	it('a reset token cannot verify an address', async () => {
		const { userId } = await idp(() =>
			registerUser(t.db, { realmId: acme, email: 'r@example.test', passwordHash: HASH }),
		);
		const token = await t.as('vrata_worker', () =>
			mintEmailToken(t.db, acme, { userId, email: 'r@example.test' }, 'reset_password'),
		);
		expect(await idp(() => verifyEmail(t.db, acme, token, knows))).toEqual(invalid);
	});
});
