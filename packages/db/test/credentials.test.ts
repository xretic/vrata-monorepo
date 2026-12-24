// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  currentPasswordHash,
  findPasswordLogin,
  recordLogin,
  updatePasswordHash,
} from '../src/repositories/credentials.js';
import { createTestDatabase, type TestDatabase } from './pglite.js';

let t: TestDatabase;
let acme: string;
let beta: string;
let ada: string;

/** As in production: the idp role, whose search_path = vrata makes e-mail comparison citext. */
const idp = <T>(work: () => Promise<T>) => t.as('vrata_idp', work);

// Not a real hash of anything: only the PHC prefix matters to the check constraint.
const HASH = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$aGFzaGhhc2g';

beforeAll(async () => {
  t = await createTestDatabase();
  acme = await t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ('acme', 'A') returning id as value`,
  );
  beta = await t.scalar<string>(
    `insert into vrata.realms (slug, display_name) values ('beta', 'B') returning id as value`,
  );
  ada = await t.scalar<string>(
    `insert into vrata.users (realm_id, email) values ($1, 'Ada@Example.test') returning id as value`,
    [acme],
  );
  await t.pg.query(
    `insert into vrata.password_credentials (realm_id, user_id, hash) values ((select realm_id from vrata.users where id = $1), $1, $2)`,
    [ada, HASH],
  );
  const off = await t.scalar<string>(
    `insert into vrata.users (realm_id, email, status) values ($1, 'off@example.test', 'disabled') returning id as value`,
    [acme],
  );
  await t.pg.query(
    `insert into vrata.password_credentials (realm_id, user_id, hash) values ((select realm_id from vrata.users where id = $1), $1, $2)`,
    [off, HASH],
  );
  await t.pg.query(`insert into vrata.users (realm_id, email) values ($1, 'nopass@example.test')`, [
    acme,
  ]);
}, 60_000);

afterAll(async () => {
  await t.close();
});

describe('currentPasswordHash', () => {
  it('reads the stored hash as the idp role, or nothing', async () => {
    expect(await idp(() => currentPasswordHash(t.db, acme, ada))).toBe(HASH);
    expect(await idp(() => currentPasswordHash(t.db, acme, beta))).toBeUndefined();
    // Right user, wrong realm.
    expect(await idp(() => currentPasswordHash(t.db, beta, ada))).toBeUndefined();
  });
});

describe('findPasswordLogin', () => {
  it('SEC-AUTH-07: reports the time of the database, the clock revocations are stamped with', async () => {
    const clock = () =>
      t.scalar<number>(`select floor(extract(epoch from clock_timestamp()))::int as value`);
    const before = await clock();
    const login = await idp(() => findPasswordLogin(t.db, acme, 'ada@example.test'));
    expect(login?.readAt).toBeGreaterThanOrEqual(before);
    expect(login?.readAt).toBeLessThanOrEqual(await clock());
  });

  it('finds the user case-insensitively within the realm', async () => {
    expect(
      await t.as('vrata_idp', () => findPasswordLogin(t.db, acme, 'ada@example.TEST')),
    ).toEqual({
      userId: ada,
      hash: HASH,
      active: true,
      readAt: expect.any(Number) as number,
    });
    expect(await idp(() => findPasswordLogin(t.db, beta, 'ada@example.test'))).toBeUndefined();
  });

  it('reports disabled users as inactive and users without a password as unknown', async () => {
    expect(await idp(() => findPasswordLogin(t.db, acme, 'off@example.test'))).toMatchObject({
      active: false,
    });
    expect(await idp(() => findPasswordLogin(t.db, acme, 'nopass@example.test'))).toBeUndefined();
    expect(await idp(() => findPasswordLogin(t.db, acme, 'nobody@example.test'))).toBeUndefined();
  });
});

describe('updatePasswordHash and recordLogin', () => {
  it('SEC-AUTH-07: never overwrites a hash that changed after the login checked it', async () => {
    const reset = `${HASH}reset`;
    await t.pg.query(`update vrata.password_credentials set hash = $1 where user_id = $2`, [
      reset,
      ada,
    ]);
    await t.as('vrata_idp', () => updatePasswordHash(t.db, acme, ada, HASH, `${HASH}stale`));
    await t.as('vrata_idp', () => updatePasswordHash(t.db, beta, ada, reset, `${HASH}elsewhere`));
    expect((await idp(() => findPasswordLogin(t.db, acme, 'ada@example.test')))?.hash).toBe(reset);
    await t.pg.query(`update vrata.password_credentials set hash = $1 where user_id = $2`, [
      HASH,
      ada,
    ]);
  });

  it('replace the hash and set last_login_at as the idp role', async () => {
    const newer = `${HASH}x`;
    await t.as('vrata_idp', async () => {
      await updatePasswordHash(t.db, acme, ada, HASH, newer);
      await recordLogin(t.db, acme, ada);
    });
    expect((await idp(() => findPasswordLogin(t.db, acme, 'ada@example.test')))?.hash).toBe(newer);
    expect(
      await t.scalar<boolean>(
        `select last_login_at is not null as value from vrata.users where id = $1`,
        [ada],
      ),
    ).toBe(true);
  });
});
