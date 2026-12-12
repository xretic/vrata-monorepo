// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dockerAvailable } from './docker.js';
import { startPostgres, type TestPostgres } from './postgres.js';

const SERVICES = ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const;
const INSUFFICIENT_PRIVILEGE = '42501';

async function ok(result: ReturnType<TestPostgres['sql']>): Promise<{ output: string }> {
  const answer = await result;
  if (!answer.ok) throw new Error(answer.message);
  return answer;
}

describe.skipIf(!dockerAvailable())('startPostgres', () => {
  let db: TestPostgres | undefined;
  const sql: TestPostgres['sql'] = (...args) => {
    if (db === undefined) throw new Error('PostgreSQL did not start');
    return db.sql(...args);
  };
  beforeAll(async () => {
    db = await startPostgres();
  });
  afterAll(() => db?.stop());

  it('runs PostgreSQL 18 with uuidv7() and citext for every service role', async () => {
    for (const role of SERVICES) {
      const result = await sql(
        role,
        `SELECT current_user, current_setting('server_version_num')::int / 10000,
                uuid_extract_version(uuidv7()), 'A@x.test'::citext = 'a@X.test'::citext`,
      );
      expect(result, role).toEqual({ ok: true, output: `${role}|18|7|t` });
    }
  });

  it('SEC-DATA-02: roles have exactly the attributes, limits and timeouts of the init script', async () => {
    const { output } = await ok(
      sql(
        'vrata_owner',
        `SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls,
                rolconnlimit, array_to_string(rolconfig, ' ')
         FROM pg_roles WHERE rolname LIKE 'vrata\\_%' AND rolname <> 'vrata_superuser' ORDER BY 1`,
      ),
    );
    const timeouts = (statement: string, idle: string) =>
      `search_path=vrata statement_timeout=${statement} idle_in_transaction_session_timeout=${idle}`;
    expect(output.split('\n')).toEqual([
      `vrata_admin|f|f|f|f|f|20|${timeouts('15s', '30s')}`,
      `vrata_idp|f|f|f|f|f|50|${timeouts('5s', '10s')}`,
      'vrata_owner|f|f|f|f|f|-1|search_path=vrata',
      `vrata_worker|f|f|f|f|f|20|${timeouts('60s', '60s')}`,
    ]);
  });

  it('SEC-DATA-02: no role is a member of another, and nothing is granted by default', async () => {
    const { output } = await ok(
      sql(
        'vrata_owner',
        `SELECT (SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
                 WHERE r.rolname LIKE 'vrata\\_%'),
                (SELECT count(*) FROM pg_default_acl)`,
      ),
    );
    expect(output).toBe('0|0');
  });

  it('SEC-DATA-02: service roles may only connect and use the vrata schema', async () => {
    for (const role of SERVICES) {
      const { output } = await ok(
        sql(
          role,
          `SELECT has_database_privilege(current_database(), 'CONNECT'),
                  has_database_privilege(current_database(), 'TEMP'),
                  has_database_privilege(current_database(), 'CREATE'),
                  has_schema_privilege('vrata', 'USAGE'), has_schema_privilege('vrata', 'CREATE'),
                  has_schema_privilege('public', 'USAGE'), has_schema_privilege('public', 'CREATE')`,
        ),
      );
      expect(output, role).toBe('t|f|f|t|f|f|f');
    }
  });

  it('SEC-DATA-02: service roles cannot create tables, temporary ones included', async () => {
    for (const role of SERVICES) {
      for (const table of ['TABLE vrata.probe', 'TABLE public.probe', 'TEMP TABLE probe']) {
        expect(await sql(role, `CREATE ${table} (id int)`), `${role}: ${table}`).toMatchObject({
          ok: false,
          sqlState: INSUFFICIENT_PRIVILEGE,
        });
      }
    }
    expect(await sql('vrata_owner', 'CREATE TABLE vrata.probe (id int)')).toMatchObject({
      ok: true,
    });
  });

  it('SEC-DATA-02: a new table is closed to service roles until a migration grants rights', async () => {
    await ok(sql('vrata_owner', 'CREATE TABLE vrata.closed (id int)'));
    for (const role of SERVICES) {
      expect(await sql(role, 'SELECT * FROM vrata.closed'), role).toMatchObject({
        ok: false,
        sqlState: INSUFFICIENT_PRIVILEGE,
      });
      const { output } = await ok(
        sql(
          role,
          `SELECT bool_or(has_table_privilege('vrata.closed', p))
           FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p`,
        ),
      );
      expect(output, role).toBe('f');
    }
  });

  it('SEC-DATA-02: each role needs its own password', async () => {
    // Also proves the helper really authenticates: the image trusts loopback by default.
    const result = await sql('vrata_owner', 'SELECT 1', db?.passwords.vrata_idp);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('password authentication failed');
  });
});
