// SPDX-License-Identifier: Apache-2.0
// Applies the real init script and the real migrations to PGlite (PostgreSQL compiled to WASM,
// in-process, no Docker) and checks the schema and every grant. PGlite runs a newer PostgreSQL
// major than production (18); the Testcontainers suite (B0.5) repeats this on PostgreSQL 18.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/schema/index.js';

const ROLES = ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const;
type Role = (typeof ROLES)[number];
const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;

let db: PGlite;

/** The SQL part of infra/postgres/init/10-roles.sh, with roles that cannot log in. */
function initSql(database: string): string {
  const script = readFileSync(
    new URL('../../../infra/postgres/init/10-roles.sh', import.meta.url),
    'utf8',
  );
  const match = /<<'SQL'\n([\s\S]*?)\nSQL\n/.exec(script);
  if (match?.[1] === undefined) throw new Error('init script: SQL block not found');
  return match[1]
    .replaceAll(/LOGIN PASSWORD :'\w+'/g, 'NOLOGIN')
    .replaceAll(':"dbname"', `"${database}"`);
}

async function as<T>(role: Role | 'vrata_owner', work: () => Promise<T>): Promise<T> {
  await db.exec(`SET ROLE ${role}; SET search_path = vrata;`);
  try {
    return await work();
  } finally {
    await db.exec('RESET ROLE; RESET search_path;');
  }
}

async function attempt(role: Role, statement: string): Promise<'ok' | 'denied'> {
  return as(role, async () => {
    try {
      await db.exec(`BEGIN; ${statement}; ROLLBACK;`);
      return 'ok';
    } catch (error: unknown) {
      await db.exec('ROLLBACK');
      if (error instanceof Error && /^(permission denied|must be owner)/.test(error.message))
        return 'denied';
      throw error;
    }
  });
}

async function scalar<T>(query: string, params: unknown[] = []): Promise<T> {
  const result = await db.query<{ value: T }>(query, params);
  const row = result.rows[0];
  if (row === undefined) throw new Error(`no row: ${query}`);
  return row.value;
}

/** Table privileges of a role as `SELECT,INSERT…` (table-wide grants only). */
async function tablePrivileges(role: Role, table: string): Promise<string> {
  const granted: string[] = [];
  for (const privilege of PRIVILEGES) {
    if (
      await scalar<boolean>('select has_table_privilege($1, $2, $3) as value', [
        role,
        `vrata.${table}`,
        privilege,
      ])
    ) {
      granted.push(privilege);
    }
  }
  return granted.join(',');
}

async function columnPrivilege(
  role: Role,
  table: string,
  column: string,
  privilege: string,
): Promise<boolean> {
  return scalar<boolean>('select has_column_privilege($1, $2, $3, $4) as value', [
    role,
    `vrata.${table}`,
    column,
    privilege,
  ]);
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { citext } });
  const database = await scalar<string>('select current_database() as value');
  await db.exec(initSql(database));
  await as('vrata_owner', () =>
    migrate(drizzle({ client: db }), {
      migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
      migrationsSchema: 'vrata',
      migrationsTable: '__drizzle_migrations',
    }),
  );
  // Fixtures, inserted by the owner.
  await db.exec(`
    SET search_path = vrata;
    INSERT INTO realms (id, slug, display_name) VALUES
      ('00000000-0000-7000-8000-000000000001', 'system', 'System'),
      ('00000000-0000-7000-8000-000000000002', 'default', 'Default');
    INSERT INTO users (id, realm_id, email) VALUES
      ('00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-000000000001', 'admin@example.test'),
      ('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-000000000002', 'user@example.test');
    INSERT INTO roles (id, realm_id, name) VALUES
      ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000001', 'owner');
    INSERT INTO audit_events (realm_id, actor_type, action, outcome, hash) VALUES
      ('00000000-0000-7000-8000-000000000001', 'system', 'test.seed', 'success', decode(repeat('00', 32), 'hex'));
    RESET search_path;
  `);
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe('migration', () => {
  it('creates every table in the vrata schema, none in public', async () => {
    const tables = await db.query<{ table_name: string; table_schema: string }>(
      `select table_schema, table_name from information_schema.tables
       where table_schema in ('vrata', 'public') and table_type = 'BASE TABLE' order by 1, 2`,
    );
    expect(tables.rows).toEqual(
      [
        '__drizzle_migrations',
        'audit_events',
        'email_tokens',
        'oidc_clients',
        'oidc_payloads',
        'password_credentials',
        'realms',
        'roles',
        'signing_keys',
        'totp_credentials',
        'user_roles',
        'users',
      ].map((table_name) => ({ table_schema: 'vrata', table_name })),
    );
  });

  it('leaves every table owned by vrata_owner', async () => {
    const owners = await db.query<{ tableowner: string }>(
      `select distinct tableowner from pg_tables where schemaname = 'vrata'`,
    );
    expect(owners.rows).toEqual([{ tableowner: 'vrata_owner' }]);
  });
});

describe('SEC-DATA-02: least-privilege grants', () => {
  // The complete table-level matrix: any change to a grant must change this test.
  const expected: Record<string, Record<Role, string>> = {
    realms: { vrata_idp: 'SELECT', vrata_admin: 'SELECT,INSERT,UPDATE', vrata_worker: 'SELECT' },
    users: {
      vrata_idp: 'SELECT,INSERT,UPDATE',
      vrata_admin: 'SELECT,INSERT,UPDATE,DELETE',
      vrata_worker: 'SELECT',
    },
    password_credentials: {
      vrata_idp: 'SELECT,INSERT,UPDATE',
      vrata_admin: 'DELETE',
      vrata_worker: '',
    },
    totp_credentials: {
      vrata_idp: 'SELECT,INSERT,UPDATE,DELETE',
      vrata_admin: 'DELETE',
      vrata_worker: '',
    },
    email_tokens: {
      vrata_idp: 'SELECT',
      vrata_admin: '',
      vrata_worker: 'SELECT,INSERT,UPDATE,DELETE',
    },
    oidc_clients: {
      vrata_idp: 'SELECT',
      vrata_admin: 'SELECT,INSERT,UPDATE,DELETE',
      vrata_worker: '',
    },
    signing_keys: { vrata_idp: 'SELECT', vrata_admin: 'SELECT,INSERT,UPDATE', vrata_worker: '' },
    oidc_payloads: {
      vrata_idp: 'SELECT,INSERT,UPDATE,DELETE',
      vrata_admin: '',
      vrata_worker: 'DELETE',
    },
    roles: { vrata_idp: 'SELECT', vrata_admin: 'SELECT,INSERT,UPDATE,DELETE', vrata_worker: '' },
    user_roles: {
      vrata_idp: 'SELECT',
      vrata_admin: 'SELECT,INSERT,UPDATE,DELETE',
      vrata_worker: '',
    },
    audit_events: { vrata_idp: 'INSERT', vrata_admin: 'SELECT,INSERT', vrata_worker: '' },
    __drizzle_migrations: { vrata_idp: '', vrata_admin: '', vrata_worker: '' },
  };

  it.each(Object.entries(expected))(
    'table %s has exactly the documented grants',
    async (table, byRole) => {
      for (const role of ROLES) {
        expect({ role, privileges: await tablePrivileges(role, table) }).toEqual({
          role,
          privileges: byRole[role],
        });
      }
    },
  );

  it('SEC-DATA-02: vrata_idp cannot UPDATE or DELETE audit_events', async () => {
    expect(await attempt('vrata_idp', 'UPDATE audit_events SET action = action')).toBe('denied');
    expect(await attempt('vrata_idp', 'DELETE FROM audit_events')).toBe('denied');
    expect(
      await attempt(
        'vrata_idp',
        `INSERT INTO audit_events (realm_id, actor_type, action, outcome, hash)
         VALUES ('00000000-0000-7000-8000-000000000001', 'system', 'test', 'success', decode(repeat('11', 32), 'hex'))`,
      ),
    ).toBe('ok');
  });

  it('SEC-DATA-02: no application role can change or remove audit events', async () => {
    for (const role of ROLES) {
      expect(await attempt(role, 'UPDATE audit_events SET outcome = outcome')).toBe('denied');
      expect(await attempt(role, 'DELETE FROM audit_events')).toBe('denied');
      expect(await attempt(role, 'TRUNCATE audit_events')).toBe('denied');
    }
  });

  it('only idp can read or write password hashes', async () => {
    expect(await columnPrivilege('vrata_idp', 'password_credentials', 'hash', 'SELECT')).toBe(true);
    expect(await columnPrivilege('vrata_admin', 'password_credentials', 'hash', 'SELECT')).toBe(
      false,
    );
    expect(
      await columnPrivilege('vrata_admin', 'password_credentials', 'must_change', 'UPDATE'),
    ).toBe(true);
    expect(await columnPrivilege('vrata_admin', 'password_credentials', 'hash', 'UPDATE')).toBe(
      false,
    );
    expect(await columnPrivilege('vrata_worker', 'password_credentials', 'hash', 'SELECT')).toBe(
      false,
    );
  });

  it('admin-api never reads TOTP seeds', async () => {
    expect(await columnPrivilege('vrata_admin', 'totp_credentials', 'secret_enc', 'SELECT')).toBe(
      false,
    );
    expect(await columnPrivilege('vrata_admin', 'totp_credentials', 'label', 'SELECT')).toBe(true);
    expect(await attempt('vrata_admin', 'SELECT secret_enc FROM totp_credentials')).toBe('denied');
  });

  it('idp redeems e-mail tokens but cannot mint them (ADR-0017)', async () => {
    expect(await columnPrivilege('vrata_idp', 'email_tokens', 'used_at', 'UPDATE')).toBe(true);
    expect(await columnPrivilege('vrata_idp', 'email_tokens', 'expires_at', 'UPDATE')).toBe(false);
    expect(
      await attempt(
        'vrata_idp',
        `INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ('00000000-0000-7000-8000-0000000000a2', 'reset_password', decode(repeat('22', 32), 'hex'), now())`,
      ),
    ).toBe('denied');
  });

  it('worker purges expired oidc_payloads without reading their contents', async () => {
    expect(await columnPrivilege('vrata_worker', 'oidc_payloads', 'expires_at', 'SELECT')).toBe(
      true,
    );
    expect(await columnPrivilege('vrata_worker', 'oidc_payloads', 'payload', 'SELECT')).toBe(false);
    expect(
      await attempt('vrata_worker', 'DELETE FROM oidc_payloads WHERE expires_at < now()'),
    ).toBe('ok');
  });

  it('no application role can create objects or change the schema', async () => {
    for (const role of ROLES) {
      expect(
        await scalar<boolean>(`select has_schema_privilege($1, 'vrata', 'CREATE') as value`, [
          role,
        ]),
      ).toBe(false);
      expect(await attempt(role, 'CREATE TABLE vrata.evil (x int)')).toBe('denied');
      expect(await attempt(role, 'ALTER TABLE vrata.users ADD COLUMN x int')).toBe('denied');
    }
  });
});

describe('constraints', () => {
  async function fails(statement: string): Promise<string> {
    await db.exec('SET search_path = vrata');
    try {
      await db.exec(`BEGIN; ${statement}; ROLLBACK;`);
      return 'accepted';
    } catch (error: unknown) {
      await db.exec('ROLLBACK');
      return error instanceof Error ? error.message : String(error);
    } finally {
      await db.exec('RESET search_path');
    }
  }

  it('makes e-mail unique per realm, case-insensitively', async () => {
    expect(
      await fails(
        `INSERT INTO users (realm_id, email) VALUES ('00000000-0000-7000-8000-000000000001', 'ADMIN@Example.TEST')`,
      ),
    ).toMatch(/users_realm_email_key/);
    expect(
      await fails(
        `INSERT INTO users (realm_id, email) VALUES ('00000000-0000-7000-8000-000000000002', 'admin@example.test')`,
      ),
    ).toBe('accepted');
  });

  it('refuses giving a user a role from another realm', async () => {
    expect(
      await fails(
        `INSERT INTO user_roles (realm_id, user_id, role_id) VALUES
         ('00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000b1')`,
      ),
    ).toMatch(/user_roles_role_fk/);
    expect(
      await fails(
        `INSERT INTO user_roles (realm_id, user_id, role_id) VALUES
         ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000b1')`,
      ),
    ).toMatch(/user_roles_user_fk/);
    expect(
      await fails(
        `INSERT INTO user_roles (realm_id, user_id, role_id) VALUES
         ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-0000000000b1')`,
      ),
    ).toBe('accepted');
  });

  it('allows one active signing key per realm and algorithm', async () => {
    const key = (kid: string, state: string) =>
      `INSERT INTO signing_keys (kid, realm_id, alg, private_jwk_enc, public_jwk, state)
       VALUES ('${kid}', '00000000-0000-7000-8000-000000000001', 'ES256', '\\x00', '{}', '${state}')`;
    expect(await fails(`${key('k1', 'active')}; ${key('k2', 'active')}`)).toMatch(
      /signing_keys_one_active/,
    );
    expect(
      await fails(`${key('k1', 'active')}; ${key('k2', 'next')}; ${key('k3', 'retired')}`),
    ).toBe('accepted');
    expect(await fails(key('k1', 'disabled'))).toMatch(/signing_keys_state_valid/);
  });

  it.each([
    [`INSERT INTO realms (slug, display_name) VALUES ('Bad_Slug', 'x')`, /realms_slug_format/],
    [`INSERT INTO realms (slug, display_name) VALUES ('a', 'x')`, /realms_slug_format/],
    [
      `INSERT INTO password_credentials (user_id, hash) VALUES ('00000000-0000-7000-8000-0000000000a1', 'plaintext')`,
      /password_credentials_hash_phc/,
    ],
    [
      `INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ('00000000-0000-7000-8000-0000000000a1', 'verify_email', '\\x00', now())`,
      /email_tokens_hash_length/,
    ],
    [
      `INSERT INTO audit_events (id, realm_id, actor_type, action, outcome, hash)
       VALUES (999, '00000000-0000-7000-8000-000000000001', 'system', 'x', 'success', decode(repeat('00', 32), 'hex'))`,
      /non-DEFAULT value into column "id"/,
    ],
    [`UPDATE users SET status = 'deleted'`, /users_status_valid/],
  ])('rejects %s', async (statement, error) => {
    expect(await fails(statement)).toMatch(error);
  });
});

describe('Drizzle schema matches the migrated database', () => {
  it('reads and writes through the typed schema, including bytea and citext', async () => {
    const orm = drizzle({ client: db, schema });
    const hash = new Uint8Array(32).fill(7);
    await as('vrata_owner', async () => {
      const [realm] = await orm
        .insert(schema.realms)
        .values({ slug: 'drizzle-check', displayName: 'Drizzle' })
        .returning();
      expect(realm?.id).toMatch(/^[0-9a-f-]{36}$/);
      if (realm === undefined) return;
      const [user] = await orm
        .insert(schema.users)
        .values({ realmId: realm.id, email: 'Mixed@Example.TEST' })
        .returning();
      expect(user?.status).toBe('active');
      const [event] = await orm
        .insert(schema.auditEvents)
        .values({
          realmId: realm.id,
          actorType: 'system',
          action: 'check',
          outcome: 'success',
          hash,
        })
        .returning();
      expect(event?.hash).toEqual(hash);
      expect(typeof event?.id).toBe('bigint');
      const found = await orm
        .select({ email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.email, 'mixed@example.test'));
      expect(found).toEqual([{ email: 'Mixed@Example.TEST' }]);
    });
  });
});
