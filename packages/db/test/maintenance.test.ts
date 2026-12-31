// SPDX-License-Identifier: Apache-2.0
// B1.18: purge of expired rows, run as vrata_worker.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeExpired } from '../src/repositories/maintenance.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let realm: string;
let user: string;
const NOW = new Date('2026-12-17T12:00:00Z');
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();
const worker = <T>(work: () => Promise<T>) => t.as('vrata_worker', work);
const ids = async (table: string, column = 'id') =>
	(
		await t.pg.query<{ v: string }>(
			`select ${column}::text as v from vrata.${table} order by 1`,
		)
	).rows.map((row) => row.v);

beforeAll(async () => {
	t = await createTestDatabase();
	realm = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ('acme', 'A') returning id as value`,
	);
	user = await t.scalar<string>(
		`insert into vrata.users (realm_id, email) values ($1, 'a@example.test') returning id as value`,
		[realm],
	);
}, 60_000);

afterAll(async () => {
	await t.close();
});

describe('purgeExpired', () => {
	it('deletes only expired payloads and tokens and old dispatched events', async () => {
		for (const [id, expires] of [
			['old-1', hours(-1)],
			['old-2', hours(-48)],
			['live', hours(1)],
		] as const) {
			await t.pg.query(
				`insert into vrata.oidc_payloads (realm_id, type, id, payload_enc, expires_at) values ($1, 'Session', $2, '', $3)`,
				[realm, id, expires],
			);
		}
		for (const [hash, expires, used] of [
			['01', hours(-1), null],
			['02', hours(-1), hours(-2)],
			['03', hours(1), null],
		] as const) {
			await t.pg.query(
				`insert into vrata.email_tokens (realm_id, user_id, purpose, token_hash, expires_at, used_at)
         values ((select realm_id from vrata.users where id = $1), $1, 'verify_email', decode(repeat($2, 32), 'hex'), $3, $4)`,
				[user, hash, expires, used],
			);
		}
		for (const [type, dispatched] of [
			['old', hours(-24 * 8)],
			['recent', hours(-1)],
			['pending', null],
		] as const) {
			await t.pg.query(
				`insert into vrata.domain_events (realm_id, type, version, payload, occurred_at, dispatched_at)
         values ($1, $2, 1, '{}', $3, $4)`,
				[realm, `test.${type}`, hours(-24 * 30), dispatched],
			);
		}
		const pendingOld = await t.scalar<string>(
			`insert into vrata.domain_events (realm_id, type, version, payload, occurred_at, attempts)
       values ($1, 'test.dead', 1, '{}', $2, 99) returning id::text as value`,
			[realm, hours(-24 * 30)],
		);

		await t.pg.query(
			`insert into vrata.realm_invitations (realm_id, email, role, expires_at)
       values ($1, 'old@example.test', 'viewer', $2), ($1, 'new@example.test', 'viewer', $3)`,
			[realm, hours(-24 * 31), hours(-24)],
		);

		expect(await worker(() => purgeExpired(t.db, { now: NOW }))).toEqual({
			oidcPayloads: 2,
			emailTokens: 2,
			domainEvents: 1,
			invitations: 1,
		});
		expect(await ids('realm_invitations', 'email')).toEqual(['new@example.test']);
		expect(await ids('oidc_payloads')).toEqual(['live']);
		expect(await ids('email_tokens', "encode(token_hash, 'hex')")).toEqual(['03'.repeat(32)]);
		const events = await t.pg.query<{ type: string }>(
			`select type from vrata.domain_events order by type`,
		);
		expect(events.rows.map((row) => row.type)).toEqual([
			'test.dead',
			'test.pending',
			'test.recent',
		]);
		expect(await ids('domain_events')).toContain(pendingOld);

		// Running again finds nothing: idempotent.
		expect(await worker(() => purgeExpired(t.db, { now: NOW }))).toEqual({
			oidcPayloads: 0,
			emailTokens: 0,
			domainEvents: 0,
			invitations: 0,
		});
	});

	it('works in bounded batches and continues on the next run', async () => {
		for (let index = 0; index < 7; index += 1) {
			await t.pg.query(
				`insert into vrata.oidc_payloads (realm_id, type, id, payload_enc, expires_at) values ($1, 'Grant', $2, '', $3)`,
				[realm, `g-${String(index)}`, hours(-1)],
			);
		}
		const first = await worker(() =>
			purgeExpired(t.db, { now: NOW, batchSize: 2, maxBatches: 2 }),
		);
		expect(first.oidcPayloads).toBe(4);
		const second = await worker(() =>
			purgeExpired(t.db, { now: NOW, batchSize: 2, maxBatches: 5 }),
		);
		expect(second.oidcPayloads).toBe(3);
		expect(await ids('oidc_payloads')).toEqual(['live']);
	});

	it('honours a custom retention for dispatched events', async () => {
		const result = await worker(() =>
			purgeExpired(t.db, { now: NOW, dispatchedRetentionMs: 30 * 60 * 1000 }),
		);
		expect(result.domainEvents).toBe(1);
	});
});
