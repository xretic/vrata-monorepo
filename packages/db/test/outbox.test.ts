// SPDX-License-Identifier: Apache-2.0
// B1.25 acceptance: rolled-back transactions emit nothing, a crash mid-batch loses nothing,
// redelivery carries the same id, and no secret or raw token reaches an event (ADR-0017).

import type { DispatchedEvent, EventSubscriber } from '@vrata/extensions';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  EMAIL_TOKEN_TTL_MS,
  mintEmailToken,
  redeemEmailToken,
} from '../src/repositories/email-tokens.js';
import { InvalidDomainEventError, relayOnce, withEvents } from '../src/repositories/outbox.js';
import { users } from '../src/schema/index.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';
import type { Database } from '../src/repositories/audit.js';

let t: TestDatabase;
let realmId = '';

const count = (table: string, where = 'true') =>
  t.as('vrata_owner', () =>
    t.scalar<number>(`select count(*)::int as value from ${table} where ${where}`),
  );

/** Registers a user the way the idp will: user row + audit event + user.created, atomically. */
function register(email: string, extraPayload: Record<string, unknown> = {}) {
  return t.as('vrata_idp', () =>
    withEvents(t.db, async (tx) => {
      const [user] = await tx.insert(users).values({ realmId, email }).returning({ id: users.id });
      if (user === undefined) throw new Error('insert returned nothing');
      return {
        result: user.id,
        audit: {
          realmId,
          actorType: 'user',
          actorId: user.id,
          action: 'user.register',
          outcome: 'success',
        },
        events: [{ type: 'user.created', payload: { userId: user.id, ...extraPayload } }],
      } as const;
    }),
  );
}

function recorder(handles: readonly string[] = ['user.created']) {
  const seen: DispatchedEvent[] = [];
  const subscriber: EventSubscriber = {
    name: 'recorder',
    handles,
    handle: (event) => {
      seen.push(event);
      return Promise.resolve();
    },
  };
  return { seen, subscriber };
}

const relay = (subscribers: readonly EventSubscriber[], options = {}) =>
  t.as('vrata_worker', () => relayOnce(t.db, subscribers, options));

beforeAll(async () => {
  t = await createTestDatabase();
  realmId = await t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ('outbox', 'Outbox') returning id as value`,
  );
}, 60_000);

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.pg.exec('delete from vrata.domain_events');
});

describe('withEvents', () => {
  it('writes the change, its audit event and its domain event together', async () => {
    const userId = await register('one@example.test');
    expect(await count('vrata.users', `id = '${userId}'`)).toBe(1);
    expect(await count('vrata.audit_events', `actor_id = '${userId}'`)).toBe(1);
    const rows = await t.pg.query<{ type: string; version: number; payload: unknown }>(
      'select type, version, payload from vrata.domain_events',
    );
    expect(rows.rows).toEqual([{ type: 'user.created', version: 1, payload: { userId } }]);
  });

  it('emits no event when the transaction rolls back', async () => {
    await expect(
      t.as('vrata_idp', () =>
        withEvents(t.db, async (tx) => {
          await tx.insert(users).values({ realmId, email: 'rollback@example.test' });
          throw new Error('business rule failed');
        }),
      ),
    ).rejects.toThrow('business rule failed');
    expect(await count('vrata.users', `email = 'rollback@example.test'`)).toBe(0);
    expect(await count('vrata.domain_events')).toBe(0);
  });

  it('SEC-DATA-03: refuses an event carrying a raw token, and writes nothing', async () => {
    await expect(register('leak@example.test', { token: 'raw-token-value' })).rejects.toThrow(
      new InvalidDomainEventError('user.created', 'invalid_payload'),
    );
    expect(await count('vrata.users', `email = 'leak@example.test'`)).toBe(0);
    expect(
      await count(
        'vrata.audit_events',
        `action = 'user.register' and outcome = 'success' and actor_id is null`,
      ),
    ).toBe(0);
    expect(await count('vrata.domain_events')).toBe(0);
  });
});

describe('relayOnce', () => {
  it('delivers each event to interested subscribers and marks it dispatched', async () => {
    const userId = await register('relay@example.test');
    const interested = recorder();
    const other = recorder(['session.revoked']);
    expect(await relay([interested.subscriber, other.subscriber])).toEqual({
      dispatched: 1,
      failed: 0,
      dead: 0,
    });
    expect(interested.seen).toMatchObject([
      { realmId, type: 'user.created', version: 1, payload: { userId } },
    ]);
    expect(other.seen).toEqual([]);
    expect(await relay([interested.subscriber])).toEqual({ dispatched: 0, failed: 0, dead: 0 });
    expect(interested.seen).toHaveLength(1);
  });

  it('dispatches an event that no subscriber handles', async () => {
    await register('nobody@example.test');
    expect(await relay([])).toEqual({ dispatched: 1, failed: 0, dead: 0 });
  });

  it('on shutdown stops after the current event and keeps what it delivered', async () => {
    await register('stop-1@example.test');
    await register('stop-2@example.test');
    await register('stop-3@example.test');
    const controller = new AbortController();
    const seen = recorder();
    const stopping: EventSubscriber = {
      ...seen.subscriber,
      handle: async (event, signal) => {
        await seen.subscriber.handle(event, signal);
        if (seen.seen.length === 2) controller.abort();
      },
    };
    expect(await relay([stopping], { signal: controller.signal })).toEqual({
      dispatched: 2,
      failed: 0,
      dead: 0,
    });
    expect(await count('vrata.domain_events', 'dispatched_at is null')).toBe(1);
    expect(await relay([recorder().subscriber])).toEqual({ dispatched: 1, failed: 0, dead: 0 });
  });

  it('backs off after a failure, twice as long each time, instead of retrying at once', async () => {
    await register('backoff@example.test');
    const failing: EventSubscriber = {
      name: 'failing',
      handles: ['user.created'],
      handle: () => Promise.reject(new Error('smtp down')),
    };
    const waitSeconds = () =>
      t.scalar<number>(
        `select round(extract(epoch from next_attempt_at - clock_timestamp()))::int as value
           from vrata.domain_events`,
      );
    expect(await relay([failing])).toEqual({ dispatched: 0, failed: 1, dead: 0 });
    expect(await relay([failing])).toEqual({ dispatched: 0, failed: 0, dead: 0 });
    expect(await count('vrata.domain_events', 'attempts = 1')).toBe(1);
    expect(Math.abs((await waitSeconds()) - 30)).toBeLessThanOrEqual(2);

    const due = () => t.pg.exec('update vrata.domain_events set next_attempt_at = now()');
    await due();
    expect(await relay([failing])).toEqual({ dispatched: 0, failed: 1, dead: 0 });
    expect(Math.abs((await waitSeconds()) - 60)).toBeLessThanOrEqual(2);
    await due();
    expect(await relay([recorder().subscriber])).toEqual({ dispatched: 1, failed: 0, dead: 0 });
  });

  it('counts a failed attempt, retries later, and leaves a dead event alone', async () => {
    await register('flaky@example.test');
    const failing: EventSubscriber = {
      name: 'failing',
      handles: ['user.created'],
      handle: () => Promise.reject(new Error('smtp down')),
    };
    const options = { maxAttempts: 2, retryBaseMs: 0 };
    expect(await relay([failing], options)).toEqual({ dispatched: 0, failed: 1, dead: 0 });
    // The last attempt: reported, or nobody would ever look at the event.
    expect(await relay([failing], options)).toEqual({ dispatched: 0, failed: 1, dead: 1 });
    expect(await relay([failing], options)).toEqual({ dispatched: 0, failed: 0, dead: 0 });
    expect(await count('vrata.domain_events', 'attempts = 2 and dispatched_at is null')).toBe(1);
    const healthy = recorder();
    expect(await relay([healthy.subscriber], { maxAttempts: 3 })).toEqual({
      dispatched: 1,
      failed: 0,
      dead: 0,
    });
  });

  it('a relay that dies in mid-pass keeps what it delivered; the event in hand comes again', async () => {
    await register('crash-1@example.test');
    await register('crash-2@example.test');
    await register('crash-3@example.test');
    const first = recorder();
    // The connection is lost after the second delivery, before its commit.
    const sameDatabase = Object.create(t.db) as Database;
    const dying = Object.assign(sameDatabase, {
      transaction: ((work) =>
        t.db.transaction(async (tx) => {
          const result = await work(tx);
          if (first.seen.length === 2) throw new Error('connection lost');
          return result;
        })) satisfies Database['transaction'],
    });
    await expect(t.as('vrata_worker', () => relayOnce(dying, [first.subscriber]))).rejects.toThrow(
      'connection lost',
    );
    expect(await count('vrata.domain_events', 'dispatched_at is null')).toBe(2);

    const second = recorder();
    expect(await relay([second.subscriber])).toEqual({ dispatched: 2, failed: 0, dead: 0 });
    // The same id, so an idempotent subscriber can tell.
    expect(second.seen[0]?.id).toBe(first.seen[1]?.id);
    expect(second.seen.map((event) => event.id)).not.toContain(first.seen[0]?.id);
  });

  it('gives up on a delivery that hangs, counts it as failed and goes on with the next event', async () => {
    await register('hang@example.test');
    await register('fine@example.test');
    const seen = recorder();
    const hanging: EventSubscriber = {
      ...seen.subscriber,
      handle: (event, signal) =>
        seen.seen.length === 0
          ? (seen.seen.push(event), new Promise<void>(() => undefined))
          : seen.subscriber.handle(event, signal),
    };
    expect(await relay([hanging], { deliveryTimeoutMs: 50 })).toEqual({
      dispatched: 1,
      failed: 1,
      dead: 0,
    });
    expect(await count('vrata.domain_events', 'attempts = 1 and dispatched_at is null')).toBe(1);
  });

  it('tells a subscriber that its time is up, and does not start the next one', async () => {
    await register('late@example.test');
    const next = recorder();
    let told = false;
    const slow: EventSubscriber = {
      name: 'slow',
      handles: ['user.created'],
      handle: (_event, signal) =>
        new Promise((done) => {
          signal.addEventListener('abort', () => {
            told = true;
            done();
          });
        }),
    };
    expect(await relay([slow, next.subscriber], { deliveryTimeoutMs: 50 })).toMatchObject({
      dispatched: 0,
      failed: 1,
    });
    expect(told).toBe(true);
    expect(next.seen).toEqual([]);
  });

  it('takes at most batchSize events in one pass', async () => {
    await register('batch-1@example.test');
    await register('batch-2@example.test');
    await register('batch-3@example.test');
    const { subscriber } = recorder();
    expect(await relay([subscriber], { batchSize: 2 })).toMatchObject({ dispatched: 2 });
    expect(await relay([subscriber], { batchSize: 2 })).toMatchObject({ dispatched: 1 });
  });

  it('the worker may change only the delivery columns', async () => {
    await register('columns@example.test');
    const denied = await t.as('vrata_worker', async () => {
      try {
        await t.pg.exec(`update domain_events set payload = '{}'`);
        return false;
      } catch (error: unknown) {
        return error instanceof Error && error.message.startsWith('permission denied');
      }
    });
    expect(denied).toBe(true);
  });
});

describe('SEC-AUTH-06: e-mail tokens', () => {
  let userId = '';
  beforeAll(async () => {
    userId = await register('tokens@example.test');
  });

  const mint = (purpose: 'verify_email' | 'reset_password', now?: Date) =>
    t.as('vrata_worker', () => mintEmailToken(t.db, realmId, userId, purpose, now));
  const redeem = (token: string, purpose: 'verify_email' | 'reset_password', now?: Date) =>
    t.as('vrata_idp', () => redeemEmailToken(t.db, realmId, token, purpose, now));

  it('mints a 256-bit token and stores only its SHA-256', async () => {
    const token = await mint('verify_email');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(
      await count('vrata.email_tokens', `token_hash = sha256(convert_to('${token}', 'UTF8'))`),
    ).toBe(1);
    const stored = await t.pg.query<{ text: string }>(
      `select encode(token_hash, 'escape') as text from vrata.email_tokens`,
    );
    expect(stored.rows.some((row) => row.text.includes(token))).toBe(false);
  });

  it('redeems once, for the right purpose only', async () => {
    const token = await mint('verify_email');
    expect(await redeem(token, 'reset_password')).toEqual({ ok: false });
    expect(await redeem(token, 'verify_email')).toEqual({ ok: true, userId });
    expect(await redeem(token, 'verify_email')).toEqual({ ok: false });
  });

  it('a new token invalidates the older one of the same purpose', async () => {
    const older = await mint('reset_password');
    const newer = await mint('reset_password');
    expect(await redeem(older, 'reset_password')).toEqual({ ok: false });
    expect(await redeem(newer, 'reset_password')).toEqual({ ok: true, userId });
  });

  it('expires after 24 h (verification) and 30 min (reset)', async () => {
    const start = new Date('2026-12-15T12:00:00Z');
    for (const purpose of ['verify_email', 'reset_password'] as const) {
      const ttl = EMAIL_TOKEN_TTL_MS[purpose];
      const token = await mint(purpose, start);
      expect(await redeem(token, purpose, new Date(start.getTime() + ttl + 1))).toEqual({
        ok: false,
      });
      const fresh = await mint(purpose, start);
      expect(await redeem(fresh, purpose, new Date(start.getTime() + ttl - 1))).toEqual({
        ok: true,
        userId,
      });
    }
    expect(EMAIL_TOKEN_TTL_MS).toEqual({ verify_email: 86_400_000, reset_password: 1_800_000 });
  });

  it('refuses malformed tokens without touching the database', async () => {
    for (const token of ['', 'short', 'x'.repeat(10_000), `${'a'.repeat(42)}=`]) {
      expect(await redeem(token, 'verify_email')).toEqual({ ok: false });
    }
  });

  it('the idp cannot mint tokens', async () => {
    await expect(
      t.as('vrata_idp', () => mintEmailToken(t.db, realmId, userId, 'verify_email')),
    ).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/^permission denied/) as unknown },
    });
  });
});
