// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dockerAvailable } from './docker.js';
import { startPostgres, type TestPostgres } from './postgres.js';

const SERVICES = ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const;
const INSUFFICIENT_PRIVILEGE = '42501';

describe.skipIf(!dockerAvailable())('startPostgres', () => {
  let db: TestPostgres;
  beforeAll(async () => {
    db = await startPostgres();
  });
  afterAll(() => db.stop());

  it('runs PostgreSQL 18 with uuidv7() and citext for every service role', async () => {
    for (const role of SERVICES) {
      const result = await db.sql(
        role,
        `SELECT current_user, current_setting('server_version_num')::int / 10000,
                uuid_extract_version(uuidv7()), 'A@x.test'::citext = 'a@X.test'::citext`,
      );
      expect(result, role).toEqual({ ok: true, output: `${role}|18|7|t` });
    }
  });

  it('SEC-DATA-02: service roles cannot create anything, only the owner can', async () => {
    for (const role of SERVICES) {
      for (const schema of ['vrata', 'public']) {
        expect(
          await db.sql(role, `CREATE TABLE ${schema}.probe (id int)`),
          `${role} in ${schema}`,
        ).toMatchObject({ ok: false, sqlState: INSUFFICIENT_PRIVILEGE });
      }
    }
    expect(await db.sql('vrata_owner', 'CREATE TABLE vrata.probe (id int)')).toMatchObject({
      ok: true,
    });
  });

  it('SEC-DATA-02: a new table is closed to service roles until a migration grants rights', async () => {
    await db.sql('vrata_owner', 'CREATE TABLE IF NOT EXISTS vrata.closed (id int)');
    for (const role of SERVICES) {
      expect(await db.sql(role, 'SELECT * FROM vrata.closed'), role).toMatchObject({
        ok: false,
        sqlState: INSUFFICIENT_PRIVILEGE,
      });
    }
  });

  it('SEC-DATA-02: each role needs its own password', async () => {
    // Also proves the helper really authenticates: the image trusts loopback by default.
    const result = await db.sql('vrata_owner', 'SELECT 1', db.passwords.vrata_idp);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('password authentication failed');
  });
});
