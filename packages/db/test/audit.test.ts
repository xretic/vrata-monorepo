// SPDX-License-Identifier: Apache-2.0
// SEC-DATA-05: the audit log is hash-chained per realm by the database and any tampering is
// detected by the verifier. Tampering is done as the superuser with the append-only trigger
// disabled, i.e. by an attacker with more power than any application role has.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appendAuditEvent,
  verifyAllAuditChains,
  verifyAuditChain,
  type AuditEventInput,
} from '../src/repositories/audit.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let realmCounter = 0;

/** A fresh realm per test keeps chains independent. */
async function newRealm(): Promise<string> {
  realmCounter += 1;
  return t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ($1, 'Test') returning id as value`,
    [`audit-${String(realmCounter).padStart(3, '0')}`],
  );
}

function event(
  realmId: string,
  action: string,
  extra: Partial<AuditEventInput> = {},
): AuditEventInput {
  return { realmId, actorType: 'user', actorId: 'u-1', action, outcome: 'success', ...extra };
}

async function appendMany(realmId: string, count: number): Promise<void> {
  await t.as('vrata_idp', async () => {
    for (let index = 1; index <= count; index += 1) {
      await appendAuditEvent(t.db, event(realmId, `test.event_${String(index)}`));
    }
  });
}

const verify = (realmId: string, batchSize?: number) =>
  t.as('vrata_admin', () =>
    verifyAuditChain(t.db, realmId, batchSize === undefined ? {} : { batchSize }),
  );

/** Changes or removes rows as the superuser, bypassing the append-only triggers. */
async function tamper(statement: string, params: unknown[] = []): Promise<void> {
  const triggers = ['audit_events_no_update', 'audit_events_no_delete'];
  for (const trigger of triggers)
    await t.pg.exec(`ALTER TABLE vrata.audit_events DISABLE TRIGGER ${trigger}`);
  try {
    await t.pg.query(statement, params);
  } finally {
    for (const trigger of triggers)
      await t.pg.exec(`ALTER TABLE vrata.audit_events ENABLE TRIGGER ${trigger}`);
  }
}

/** Edits an event and recomputes its own hash, as a careful attacker would. */
async function rewrite(realmId: string, chainSeq: number): Promise<void> {
  const where = 'where realm_id = $1 and chain_seq = $2';
  await tamper(`update vrata.audit_events set outcome = 'failure' ${where}`, [realmId, chainSeq]);
  await tamper(
    `update vrata.audit_events
        set hash = sha256(coalesce(prev_hash, ''::bytea) || vrata.audit_canonical(audit_events))
      ${where}`,
    [realmId, chainSeq],
  );
}

async function headOf(realmId: string): Promise<Uint8Array> {
  return t.scalar<Uint8Array>(
    'select hash as value from vrata.audit_events where realm_id = $1 order by chain_seq desc limit 1',
    [realmId],
  );
}

beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('SEC-DATA-05: audit hash chain', () => {
  it('idp appends without being able to read the log, and the chain verifies', async () => {
    const realm = await newRealm();
    await appendMany(realm, 5);
    const result = await verify(realm);
    expect(result).toEqual({ ok: true, events: 5, head: await headOf(realm) });
  });

  it('stores an address inet accepts, and never fails on one it does not', async () => {
    const realm = await newRealm();
    const seen = ['203.0.113.7', '::ffff:203.0.113.7', 'fe80::1%eth0', 'unknown', ''];
    await t.as('vrata_idp', async () => {
      for (const ip of seen) await appendAuditEvent(t.db, event(realm, 'test.ip', { ip }));
    });
    const rows = await t.pg.query<{ ip: string | null }>(
      'select host(ip) as ip from vrata.audit_events where realm_id = $1 order by chain_seq',
      [realm],
    );
    expect(rows.rows.map((row) => row.ip)).toEqual([
      '203.0.113.7',
      '::ffff:203.0.113.7',
      'fe80::1',
      null,
      null,
    ]);
    expect(await verify(realm)).toMatchObject({ ok: true, events: seen.length });
  });

  it('numbers each realm from 1 and links each event to the previous one', async () => {
    const [a, b] = [await newRealm(), await newRealm()];
    await t.as('vrata_idp', async () => {
      await appendAuditEvent(t.db, event(a, 'a.1'));
      await appendAuditEvent(t.db, event(b, 'b.1'));
      await appendAuditEvent(t.db, event(a, 'a.2'));
    });
    const rows = await t.pg.query<{ action: string; chain_seq: number; linked: boolean }>(
      `select action, chain_seq::int as chain_seq,
              prev_hash is not distinct from lag(hash) over (partition by realm_id order by chain_seq) as linked
         from vrata.audit_events where realm_id in ($1, $2) order by action`,
      [a, b],
    );
    expect(rows.rows).toEqual([
      { action: 'a.1', chain_seq: 1, linked: true },
      { action: 'a.2', chain_seq: 2, linked: true },
      { action: 'b.1', chain_seq: 1, linked: true },
    ]);
  });

  it('ignores chain values a caller tries to supply', async () => {
    const realm = await newRealm();
    await appendMany(realm, 1);
    await t.as('vrata_idp', () =>
      t.pg.query(
        `insert into audit_events (realm_id, actor_type, action, outcome, chain_seq, prev_hash, hash)
         values ($1, 'user', 'forged', 'success', 99, decode(repeat('ab', 32), 'hex'), decode(repeat('cd', 32), 'hex'))`,
        [realm],
      ),
    );
    expect(await verify(realm)).toMatchObject({ ok: true, events: 2 });
  });

  it('takes the time of an event from the database, not from the caller', async () => {
    const realm = await newRealm();
    await t.as('vrata_idp', () =>
      t.pg.query(
        `insert into audit_events (realm_id, actor_type, action, outcome, occurred_at, hash)
         values ($1, 'user', 'backdated', 'success', '2000-01-01T00:00:00Z', decode(repeat('cd', 32), 'hex'))`,
        [realm],
      ),
    );
    const year = await t.scalar<number>(
      `select extract(year from occurred_at)::int as value from vrata.audit_events where realm_id = $1`,
      [realm],
    );
    expect(year).toBeGreaterThan(2000);
    expect(await verify(realm)).toMatchObject({ ok: true, events: 1 });
  });

  it('verifies across batch boundaries', async () => {
    const realm = await newRealm();
    await appendMany(realm, 7);
    for (const batchSize of [1, 2, 3, 7, 100]) {
      expect(await verify(realm, batchSize)).toMatchObject({ ok: true, events: 7 });
    }
  });

  it('reports an empty chain as valid with no head', async () => {
    expect(await verify(await newRealm())).toEqual({ ok: true, events: 0, head: null });
  });

  it.each([
    ['action', `'user.deleted'`],
    ['actor_type', `'admin'`],
    ['actor_id', `'u-2'`],
    ['target_type', `'user'`],
    ['target_id', `'victim'`],
    ['ip', `'203.0.113.7'`],
    ['user_agent', `'curl'`],
    ['request_id', `'req-x'`],
    ['outcome', `'failure'`],
    ['details', `'{"note":"edited"}'::jsonb`],
    ['occurred_at', `occurred_at - interval '1 day'`],
  ])('detects an edit of %s (hash_mismatch)', async (column, value) => {
    const realm = await newRealm();
    await appendMany(realm, 3);
    await tamper(
      `update vrata.audit_events set ${column} = ${value} where realm_id = $1 and chain_seq = 2`,
      [realm],
    );
    expect(await verify(realm)).toEqual({ ok: false, chainSeq: 2n, reason: 'hash_mismatch' });
  });

  it('detects an edit whose hash was recomputed (broken_link on the next event)', async () => {
    const realm = await newRealm();
    await appendMany(realm, 3);
    await rewrite(realm, 2);
    expect(await verify(realm)).toEqual({ ok: false, chainSeq: 3n, reason: 'broken_link' });
  });

  it('detects a deleted event in the middle (sequence_gap)', async () => {
    const realm = await newRealm();
    await appendMany(realm, 4);
    await tamper('delete from vrata.audit_events where realm_id = $1 and chain_seq = 2', [realm]);
    expect(await verify(realm)).toEqual({ ok: false, chainSeq: 2n, reason: 'sequence_gap' });
  });

  it('a rewritten tail verifies, but its head no longer matches an exported anchor', async () => {
    const realm = await newRealm();
    await appendMany(realm, 3);
    const anchor = await headOf(realm);
    await rewrite(realm, 3);
    const result = await verify(realm);
    expect(result.ok).toBe(true);
    expect(result.ok && result.head).not.toEqual(anchor);
  });

  it('verifies every realm, ordered by slug', async () => {
    const reports = await t.as('vrata_admin', () => verifyAllAuditChains(t.db));
    expect(reports.map((report) => report.realm)).toEqual(
      [...reports.map((report) => report.realm)].sort(),
    );
    expect(reports.length).toBeGreaterThan(5);
  });
});

describe('append-only enforcement', () => {
  it('refuses UPDATE, DELETE and TRUNCATE even for the owner', async () => {
    const realm = await newRealm();
    await appendMany(realm, 1);
    for (const statement of [
      'update vrata.audit_events set outcome = outcome',
      'delete from vrata.audit_events',
      'truncate vrata.audit_events',
    ]) {
      await expect(t.as('vrata_owner', () => t.pg.exec(statement))).rejects.toThrow(
        'audit_events is append-only',
      );
    }
  });

  it('lets only vrata_admin (the verifier) call audit_canonical', async () => {
    const allowed = async (role: string) =>
      t.scalar<boolean>(
        `select has_function_privilege($1, 'vrata.audit_canonical(vrata.audit_events)', 'EXECUTE') as value`,
        [role],
      );
    expect(await allowed('vrata_admin')).toBe(true);
    expect(await allowed('vrata_idp')).toBe(false);
    expect(await allowed('vrata_worker')).toBe(false);
  });
});
