// SPDX-License-Identifier: Apache-2.0
// B1.21, SEC-AUTH-11: no default administrator; the first owner comes from a one-time link.
import { sha256 } from '@vrata/crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findAdminRoles } from '../src/repositories/admins.js';
import { bootstrapOwner } from '../src/repositories/bootstrap.js';
import { redeemEmailToken } from '../src/repositories/email-tokens.js';
import { completePasswordReset } from '../src/repositories/password-reset.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
const admin = <T>(work: () => Promise<T>) => t.as('vrata_admin', work);
const HASH = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$bmV3bmV3bmV3';
const systemId = () =>
  t.scalar<string>(`select id as value from vrata.realms where slug = 'system'`);
const tokens = async (userId: string) =>
  (
    await t.pg.query<{ purpose: string; hours: number; hash: Uint8Array }>(
      `select purpose, round(extract(epoch from expires_at - now()) / 3600)::int as hours,
              token_hash as hash
         from vrata.email_tokens where user_id = $1`,
      [userId],
    )
  ).rows;

beforeAll(async () => {
  t = await createTestDatabase();
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('SEC-AUTH-11: bootstrapOwner', () => {
  it('starts with no administrator at all', async () => {
    expect(await t.scalar<number>(`select count(*)::int as value from vrata.users`)).toBe(0);
  });

  it('creates the system realm, the fixed roles and a password-less owner with a 24 h link', async () => {
    const result = await admin(() => bootstrapOwner(t.db, 'Root@Example.test'));
    if (!result.ok) throw new Error('refused');
    expect(result.reissued).toBe(false);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const realm = await t.pg.query<{ settings: unknown }>(
      `select settings from vrata.realms where slug = 'system'`,
    );
    expect(realm.rows[0]?.settings).toEqual({ mfa: { required: true } });
    const roleNames = await t.pg.query<{ name: string }>(
      `select name from vrata.roles where realm_id = $1 order by name`,
      [await systemId()],
    );
    expect(roleNames.rows.map((row) => row.name)).toEqual(['admin', 'owner', 'viewer']);
    expect(await admin(() => findAdminRoles(t.db, result.userId))).toEqual(['owner']);
    expect(
      await t.scalar<number>(`select count(*)::int as value from vrata.password_credentials`),
    ).toBe(0);
    const [token] = await tokens(result.userId);
    expect(token).toMatchObject({ purpose: 'reset_password', hours: 24 });
    // Only the hash is stored.
    expect(Buffer.from(token?.hash ?? []).equals(Buffer.from(sha256(result.token)))).toBe(true);
    const events = await t.pg.query<{ action: string; actor_type: string; details: unknown }>(
      `select action, actor_type, details from vrata.audit_events where realm_id = $1`,
      [await systemId()],
    );
    expect(events.rows).toEqual([
      { action: 'admin.bootstrap', actor_type: 'system', details: { reissued: false } },
    ]);
    expect(JSON.stringify(events.rows)).not.toContain(result.token);
  });

  it('gives a new link for the same pending e-mail; the old link stops working', async () => {
    const first = await admin(() => bootstrapOwner(t.db, 'root@example.test'));
    const second = await admin(() => bootstrapOwner(t.db, 'ROOT@example.test'));
    if (!first.ok || !second.ok) throw new Error('refused');
    expect(second).toMatchObject({ reissued: true, userId: first.userId });
    expect(await tokens(first.userId)).toHaveLength(1);
    const realm = await systemId();
    expect(
      await t.as('vrata_idp', () => redeemEmailToken(t.db, realm, first.token, 'reset_password')),
    ).toEqual({
      ok: false,
    });
  });

  it('refuses a second, different owner while one is pending', async () => {
    expect(await admin(() => bootstrapOwner(t.db, 'other@example.test'))).toEqual({
      ok: false,
      reason: 'owner_exists',
    });
  });

  it('the link sets the password once; after that every bootstrap is refused', async () => {
    const issued = await admin(() => bootstrapOwner(t.db, 'root@example.test'));
    if (!issued.ok) throw new Error('refused');
    const realm = await systemId();
    const choose = () => Promise.resolve({ ok: true as const, hash: HASH });
    const done = await t.as('vrata_idp', () =>
      completePasswordReset(t.db, realm, issued.token, choose),
    );
    expect(done).toMatchObject({ ok: true });
    const again = await t.as('vrata_idp', () =>
      completePasswordReset(t.db, realm, issued.token, choose),
    );
    expect(again).toMatchObject({ ok: false });
    for (const email of ['root@example.test', 'other@example.test']) {
      expect(await admin(() => bootstrapOwner(t.db, email))).toEqual({
        ok: false,
        reason: 'owner_exists',
      });
    }
    const failures = await t.scalar<number>(
      `select count(*)::int as value from vrata.audit_events
        where action = 'admin.bootstrap' and outcome = 'failure'`,
    );
    expect(failures).toBe(3);
  });

  it('refuses an e-mail of a system user who already has a password or is disabled', async () => {
    const fresh = await createTestDatabase();
    try {
      const realm = await fresh.scalar<string>(
        `insert into vrata.realms (slug, display_name) values ('system', 'S') returning id as value`,
      );
      const user = await fresh.scalar<string>(
        `insert into vrata.users (realm_id, email) values ($1, 'x@example.test') returning id as value`,
        [realm],
      );
      await fresh.pg.query(
        `insert into vrata.password_credentials (realm_id, user_id, hash) values ((select realm_id from vrata.users where id = $1), $1, $2)`,
        [user, HASH],
      );
      expect(
        await fresh.as('vrata_admin', () => bootstrapOwner(fresh.db, 'x@example.test')),
      ).toEqual({
        ok: false,
        reason: 'email_in_use',
      });
      await fresh.pg.query(
        `insert into vrata.users (realm_id, email, status) values ($1, 'off@example.test', 'disabled')`,
        [realm],
      );
      expect(
        await fresh.as('vrata_admin', () => bootstrapOwner(fresh.db, 'off@example.test')),
      ).toEqual({
        ok: false,
        reason: 'email_in_use',
      });
      // A password-less, active system user is promoted to owner.
      await fresh.pg.query(
        `insert into vrata.users (realm_id, email) values ($1, 'new@example.test')`,
        [realm],
      );
      expect(
        await fresh.as('vrata_admin', () => bootstrapOwner(fresh.db, 'new@example.test')),
      ).toMatchObject({
        ok: true,
        reissued: false,
      });
    } finally {
      await fresh.close();
    }
  });

  it('lets the operator recover when the last owner is disabled, but not while one is active', async () => {
    const fresh = await createTestDatabase();
    try {
      const bootstrap = (email: string) =>
        fresh.as('vrata_admin', () => bootstrapOwner(fresh.db, email));
      const lost = await bootstrap('lost@example.test');
      if (!lost.ok) throw new Error('refused');
      await fresh.pg.query(
        `insert into vrata.password_credentials (realm_id, user_id, hash) values ((select realm_id from vrata.users where id = $1), $1, $2)`,
        [lost.userId, HASH],
      );
      expect(await bootstrap('rescue@example.test')).toEqual({ ok: false, reason: 'owner_exists' });
      await fresh.pg.query(`update vrata.users set status = 'disabled' where id = $1`, [
        lost.userId,
      ]);
      expect(await bootstrap('lost@example.test')).toEqual({ ok: false, reason: 'email_in_use' });
      expect(await bootstrap('rescue@example.test')).toMatchObject({ ok: true, reissued: false });
    } finally {
      await fresh.close();
    }
  });

  it('SEC-DATA-02: the token function is vrata_admin only and refuses anyone but a pending system user', async () => {
    const may = (role: string) =>
      t.scalar<boolean>(
        `select has_function_privilege($1, 'vrata.issue_admin_enrollment_token(uuid, bytea)', 'EXECUTE') as value`,
        [role],
      );
    expect(await may('vrata_admin')).toBe(true);
    expect(await may('vrata_idp')).toBe(false);
    expect(await may('vrata_worker')).toBe(false);
    const issue = (userId: string, hash: Uint8Array) =>
      admin(() =>
        t.pg.query('select vrata.issue_admin_enrollment_token($1, $2)', [
          userId,
          Buffer.from(hash),
        ]),
      );
    const owner = await t.scalar<string>(
      `select id as value from vrata.users where lower(email::text) = 'root@example.test'`,
    );
    await expect(issue(owner, new Uint8Array(32))).rejects.toThrow(
      'not a pending system realm user',
    );
    const acme = await t.scalar<string>(
      `insert into vrata.realms (slug, display_name) values ('acme', 'A') returning id as value`,
    );
    const customer = await t.scalar<string>(
      `insert into vrata.users (realm_id, email) values ($1, 'c@example.test') returning id as value`,
      [acme],
    );
    await expect(issue(customer, new Uint8Array(32))).rejects.toThrow(
      'not a pending system realm user',
    );
    await expect(issue(customer, new Uint8Array(3))).rejects.toThrow('32-byte token hash');
    await expect(admin(() => t.pg.query('select * from vrata.email_tokens'))).rejects.toThrow(
      /permission denied/,
    );
  });
});
