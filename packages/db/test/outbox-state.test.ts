// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	discardDeadEvents,
	outboxBacklog,
	retryDeadEvents,
} from '../src/repositories/outbox-state.js';
import { RELAY_DEFAULTS, relayOnce } from '../src/repositories/outbox.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let realmId = '';
const worker = <T>(work: () => Promise<T>) => t.as('vrata_worker', work);
const USER = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

const event = (type: string, attempts: number, ageSeconds = 0, dispatched = false) =>
	t.pg.query(
		`insert into vrata.domain_events
       (realm_id, type, version, payload, attempts, occurred_at, dispatched_at, next_attempt_at)
     values ($1, $2, 1, $3, $4, now() - make_interval(secs => $5),
             case when $6 then now() end, now() + interval '1 hour')`,
		[realmId, type, { userId: USER }, attempts, ageSeconds, dispatched],
	);

beforeAll(async () => {
	t = await createTestDatabase();
	realmId = await t.scalar<string>(
		`insert into vrata.realms (slug, display_name) values ('outbox', 'O') returning id as value`,
	);
}, 60_000);
afterAll(async () => {
	await t.close();
});
beforeEach(async () => {
	await t.pg.exec('delete from vrata.domain_events');
});

describe('outboxBacklog', () => {
	it('counts what waits and what is dead, by type', async () => {
		expect(await worker(() => outboxBacklog(t.db))).toEqual([]);
		await event('user.created', 0, 10);
		await event('user.created', 9, 120);
		await event('user.created', RELAY_DEFAULTS.maxAttempts, 9_000);
		await event('user.created', 0, 50_000, true);
		await event('user.password_changed', RELAY_DEFAULTS.maxAttempts, 9_000);
		const [created, changed] = await worker(() => outboxBacklog(t.db));
		expect(created).toMatchObject({ type: 'user.created', waiting: 2, dead: 1 });
		// The dead one is older, but nobody waits for it any more.
		expect(created?.oldestWaitingSeconds).toBeGreaterThanOrEqual(120);
		expect(created?.oldestWaitingSeconds).toBeLessThan(1_000);
		expect(changed).toEqual({
			type: 'user.password_changed',
			waiting: 0,
			dead: 1,
			oldestWaitingSeconds: 0,
		});
	});
});

describe('retryDeadEvents', () => {
	it('starts dead events again, and only those', async () => {
		await event('user.password_changed', RELAY_DEFAULTS.maxAttempts);
		await event('user.created', 3);
		await event('user.created', RELAY_DEFAULTS.maxAttempts, 0, true);
		const seen: string[] = [];
		const subscriber = {
			name: 'recorder',
			handles: ['user.created', 'user.password_changed'],
			handle: (delivered: { readonly type: string }) => {
				seen.push(delivered.type);
				return Promise.resolve();
			},
		};
		const relay = () => worker(() => relayOnce(t.db, [subscriber]));
		await relay();
		expect(seen).toEqual([]);

		expect(await worker(() => retryDeadEvents(t.db))).toBe(1);
		await relay();
		expect(seen).toEqual(['user.password_changed']);
		expect(await worker(() => retryDeadEvents(t.db))).toBe(0);
		// The one that waits for its next attempt keeps its place.
		expect(await worker(() => outboxBacklog(t.db))).toMatchObject([
			{ type: 'user.created', waiting: 1, dead: 0 },
		]);
	});

	it('drops dead events when told to, and only those', async () => {
		await event('user.password_changed', RELAY_DEFAULTS.maxAttempts);
		await event('user.created', 3);
		await event('user.created', RELAY_DEFAULTS.maxAttempts, 0, true);
		expect(await worker(() => discardDeadEvents(t.db))).toBe(1);
		expect(await worker(() => outboxBacklog(t.db))).toMatchObject([
			{ type: 'user.created', waiting: 1, dead: 0 },
		]);
		expect(await t.scalar('select count(*)::int as value from vrata.domain_events')).toBe(2);
	});

	it('SEC-DATA-02: is for the worker role only', async () => {
		await event('user.created', RELAY_DEFAULTS.maxAttempts);
		for (const role of ['vrata_idp', 'vrata_admin'] as const) {
			await expect(t.as(role, () => retryDeadEvents(t.db))).rejects.toThrow();
			await expect(t.as(role, () => outboxBacklog(t.db))).rejects.toThrow();
		}
	});
});
