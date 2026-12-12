// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url';
import {
  dockerAvailable,
  startPostgres,
  type DatabaseRole,
  type TestPostgres,
} from '@vrata/testing';
import { eq, is } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, readMigrations, type Migration } from './migrator.js';
import * as schema from './schema/index.js';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const SERVICES = ['vrata_admin', 'vrata_idp', 'vrata_worker'] as const;

/** Every column but `id`, see the migration. */
const AUDIT_COLUMNS =
  'realm_id,occurred_at,actor_type,actor_id,action,target_type,target_id,ip,user_agent,request_id,outcome,details,prev_hash,hash';

/**
 * Every table right of every service role (docs/architecture/data-model.md#database-roles).
 * S, I, U, D = SELECT, INSERT, UPDATE, DELETE; `U(a,b)` is a right on those columns only.
 * Adding a table or a grant without a row here fails the test.
 */
const RIGHTS: Readonly<Record<string, Readonly<Record<(typeof SERVICES)[number], string>>>> = {
  audit_events: {
    vrata_admin: `S I(${AUDIT_COLUMNS})`,
    vrata_idp: `I(${AUDIT_COLUMNS})`,
    vrata_worker: '',
  },
  email_tokens: {
    vrata_admin: '',
    vrata_idp: 'S U(used_at)',
    vrata_worker: 'S I D U(used_at)',
  },
  oidc_clients: {
    vrata_admin: 'S I D U(metadata,secret_enc,first_party)',
    vrata_idp: 'S',
    vrata_worker: '',
  },
  oidc_payloads: {
    vrata_admin: '',
    vrata_idp:
      'S I D U(payload_enc,user_id,grant_id_hash,uid_hash,user_code_hash,expires_at,consumed_at)',
    vrata_worker: 'D S(expires_at)',
  },
  password_credentials: {
    vrata_admin: '',
    vrata_idp: 'S I U(hash,must_change,updated_at)',
    vrata_worker: '',
  },
  realms: {
    vrata_admin: 'S U(display_name,settings,branding,updated_at)',
    vrata_idp: 'S',
    vrata_worker: 'S',
  },
  roles: { vrata_admin: 'S', vrata_idp: 'S', vrata_worker: '' },
  schema_migrations: { vrata_admin: '', vrata_idp: '', vrata_worker: '' },
  signing_keys: { vrata_admin: '', vrata_idp: 'S', vrata_worker: '' },
  totp_credentials: {
    vrata_admin: '',
    vrata_idp: 'S I D U(confirmed_at,last_used_step,label,last_used_at)',
    vrata_worker: '',
  },
  user_roles: { vrata_admin: 'S I D', vrata_idp: 'S', vrata_worker: '' },
  users: {
    vrata_admin: 'S I D U(status)',
    vrata_idp: 'S I U(email_verified_at,last_login_at)',
    vrata_worker: 'S',
  },
};

const INSUFFICIENT_PRIVILEGE = { code: '42501' };
const FOREIGN_KEY_VIOLATION = { code: '23503' };
const UNIQUE_VIOLATION = { code: '23505' };
const CHECK_VIOLATION = { code: '23514' };

describe.skipIf(!dockerAvailable())('migrations', () => {
  let server: TestPostgres | undefined;
  let migrations: readonly Migration[];
  const clients: pg.Client[] = [];

  async function connect(role: DatabaseRole): Promise<pg.Client> {
    if (server === undefined) throw new Error('PostgreSQL did not start');
    const client = new pg.Client({
      host: server.host,
      port: server.port,
      database: server.database,
      user: role,
      password: server.passwords[role],
    });
    await client.connect();
    clients.push(client);
    return client;
  }

  let owner: pg.Client;
  const id = async (sql: string, values: unknown[] = []) => {
    const { rows } = await owner.query<{ id: string }>(sql, values);
    return rows[0]?.id ?? '';
  };
  const realm = (slug: string) =>
    id(`INSERT INTO realms (slug, display_name) VALUES ($1, $1) RETURNING id`, [slug]);
  const user = (realmId: string, email: string) =>
    id('INSERT INTO users (realm_id, email) VALUES ($1, $2) RETURNING id', [realmId, email]);

  beforeAll(async () => {
    server = await startPostgres();
    migrations = await readMigrations(FOLDER);
    owner = await connect('vrata_owner');
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.end()));
    await server?.stop();
  });

  it('applies everything once, also when two jobs start together', async () => {
    const second = await connect('vrata_owner');
    const results = await Promise.all([migrate(owner, migrations), migrate(second, migrations)]);
    const applied = results.map((result) => result.applied.length).sort((a, b) => a - b);
    expect(applied).toEqual([0, migrations.length]);
    expect(await migrate(owner, migrations)).toEqual({ applied: [], unknown: [] });
  });

  it('SEC-DATA-02: only vrata_owner can run migrations', async () => {
    const idp = await connect('vrata_idp');
    await expect(migrate(idp, migrations)).rejects.toThrow('vrata_owner only');
  });

  it('refuses a changed migration and rolls back a failing one', async () => {
    const [first, ...rest] = migrations;
    if (first === undefined) throw new Error('no migrations');
    await expect(migrate(owner, [{ ...first, hash: 'other' }, ...rest])).rejects.toThrow(
      /applied with other content/,
    );

    const broken: Migration = {
      tag: '9999_broken',
      sql: 'CREATE TABLE half_done (id int); SELECT no_such_column;',
      hash: 'x',
    };
    await expect(migrate(owner, [...migrations, broken])).rejects.toThrow(
      /9999_broken failed and was rolled back: SQLSTATE 42703, .*no_such_column/,
    );
    const ending = { ...broken, sql: 'SELECT 1; COMMIT; SELECT 2' };
    await expect(migrate(owner, [...migrations, ending])).rejects.toThrow(
      /contains COMMIT or ROLLBACK: part of it may be applied/,
    );
    const { rows } = await owner.query("SELECT to_regclass('vrata.half_done') AS found");
    expect(rows).toEqual([{ found: null }]);
  });

  it('lets an older release start against a newer database', async () => {
    const newer: Migration = { tag: '9998_newer', sql: 'SELECT 1', hash: 'newer' };
    await migrate(owner, [...migrations, newer]);
    expect(await migrate(owner, migrations)).toEqual({ applied: [], unknown: ['9998_newer'] });
    await owner.query("DELETE FROM schema_migrations WHERE tag = '9998_newer'");
  });

  it('SEC-DATA-02: every service role has exactly the reviewed rights on every table', async () => {
    const { rows } = await owner.query<{ table: string; role: string; rights: string }>(
      `SELECT c.relname AS table, r.role,
              concat_ws(' ',
                (SELECT string_agg(left(p.name, 1), ' ' ORDER BY p.position)
                 FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'])
                      WITH ORDINALITY AS p (name, position)
                 WHERE has_table_privilege(r.role, c.oid, p.name)),
                (SELECT string_agg(format('%s(%s)', right_name, columns), ' ' ORDER BY right_name)
                 FROM (SELECT left(acl.privilege_type, 1), string_agg(a.attname, ',' ORDER BY a.attnum)
                       FROM pg_attribute a, aclexplode(a.attacl) acl
                       WHERE a.attrelid = c.oid AND acl.grantee = r.role::regrole
                       GROUP BY acl.privilege_type) AS g (right_name, columns))) AS rights
       FROM pg_class c, unnest($1::text[]) AS r (role)
       WHERE c.relnamespace = 'vrata'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')`,
      [SERVICES],
    );
    const actual: Record<string, Record<string, string>> = {};
    for (const { table, role, rights } of rows) (actual[table] ??= {})[role] = rights;
    expect(actual).toEqual(RIGHTS);
  });

  it('SEC-DATA-02: nothing else is granted: PUBLIC, grant options, sequences, functions, schemas', async () => {
    // citext's own functions live in the schema too; they belong to the superuser.
    const { rows } = await owner.query<{ granted: string }>(
      `WITH acls (name, owner, acl) AS (
         SELECT relname::text, relowner, relacl FROM pg_class
           WHERE relnamespace = 'vrata'::regnamespace
         UNION ALL SELECT c.relname || '.' || a.attname, c.relowner, a.attacl
           FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
           WHERE c.relnamespace = 'vrata'::regnamespace
         UNION ALL SELECT proname || '()', proowner, coalesce(proacl, acldefault('f', proowner))
           FROM pg_proc WHERE proowner = 'vrata_owner'::regrole
         UNION ALL SELECT nspname::text, nspowner, nspacl FROM pg_namespace WHERE nspname = 'vrata'
       )
       SELECT format('%s: %s to %s', name, g.privilege_type,
                     CASE g.grantee WHEN 0 THEN 'PUBLIC' ELSE g.grantee::regrole::text END) AS granted
       FROM acls, aclexplode(acl) g JOIN pg_roles r ON true
       WHERE r.rolname = 'vrata_owner' AND g.grantee <> owner
         AND (g.grantee = 0 OR g.is_grantable OR name IN ('vrata', 'audit_events_id_seq')
              OR name LIKE '%()')
       ORDER BY 1`,
    );
    expect(rows.map(({ granted }) => granted)).toEqual(
      SERVICES.map((role) => `vrata: USAGE to ${role}`),
    );

    const members = await owner.query(
      `SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
       WHERE r.rolname LIKE 'vrata\\_%'`,
    );
    expect(members.rowCount).toBe(0);
  });

  it('SEC-DATA-02: a function of a later migration is closed to every service', async () => {
    await owner.query('CREATE FUNCTION later() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$');
    const { rows } = await owner.query(
      "SELECT bool_or(has_function_privilege(role, 'later()', 'EXECUTE')) AS open FROM unnest($1::text[]) role",
      [SERVICES],
    );
    expect(rows).toEqual([{ open: false }]);
    await owner.query('DROP FUNCTION later()');
  });

  it('SEC-DATA-02: no service can move a row to another realm or user, or rename a realm', async () => {
    const idp = await connect('vrata_idp');
    const admin = await connect('vrata_admin');
    for (const [client, statement] of [
      [idp, "UPDATE users SET status = 'active'"],
      [idp, 'UPDATE users SET realm_id = realm_id'],
      [idp, 'UPDATE password_credentials SET user_id = user_id'],
      [idp, 'UPDATE totp_credentials SET user_id = user_id'],
      [idp, 'UPDATE oidc_payloads SET realm_id = realm_id'],
      [admin, 'UPDATE realms SET slug = slug'],
      [admin, 'UPDATE users SET email = email'],
      [admin, 'UPDATE oidc_clients SET realm_id = realm_id'],
    ] as const) {
      await expect(client.query(statement), statement).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
      );
    }
  });

  it('refuses secrets in public columns, unknown algorithms and unknown token purposes', async () => {
    const realmId = await realm('checks');
    const userId = await user(realmId, 'checks@example.test');
    const key = `INSERT INTO signing_keys (realm_id, alg, private_jwk_enc, public_jwk, state)
                 VALUES ($1, $2, '\\x00', $3, 'next')`;
    const token = `INSERT INTO email_tokens (realm_id, user_id, purpose, email, token_hash, expires_at)
                   VALUES ($1, $2, $3, 'checks@example.test', $4, now())`;
    for (const [statement, values] of [
      [key, [realmId, 'ES256', { kty: 'EC', d: 'private' }]],
      [key, [realmId, 'HS256', { kty: 'oct' }]],
      [
        'INSERT INTO oidc_clients (realm_id, client_id, metadata) VALUES ($1, $2, $3)',
        [realmId, 'app', { client_secret: 'plain' }],
      ],
      [token, [realmId, userId, 'anything', Buffer.alloc(32, 7)]],
      ['INSERT INTO users (realm_id, email) VALUES ($1, $2)', [realmId, `${'x'.repeat(320)}@x`]],
    ] as const) {
      await expect(
        owner.query(statement, [...values]),
        JSON.stringify(values),
      ).rejects.toMatchObject(CHECK_VIOLATION);
    }
    await owner.query(key, [realmId, 'ES256', { kty: 'EC', x: 'public' }]);
    await owner.query(token, [realmId, userId, 'verify_email', Buffer.alloc(32, 7)]);
  });

  it('SEC-DATA-02: no service can change or delete an audit event', async () => {
    const realmId = await realm('audit-test');
    const hash = Buffer.alloc(32, 1);
    const insert = `INSERT INTO audit_events (realm_id, actor_type, action, outcome, prev_hash, hash)
                    VALUES ($1, 'system', 'test', 'success', $2, $3)`;
    const idp = await connect('vrata_idp');
    await idp.query(insert, [realmId, null, hash]);

    for (const role of SERVICES) {
      const client = await connect(role);
      for (const statement of [
        "UPDATE audit_events SET action = 'changed'",
        'DELETE FROM audit_events',
        'TRUNCATE audit_events',
      ]) {
        await expect(client.query(statement), `${role}: ${statement}`).rejects.toMatchObject(
          INSUFFICIENT_PRIVILEGE,
        );
      }
    }
    await expect(idp.query('SELECT * FROM audit_events')).rejects.toMatchObject(
      INSUFFICIENT_PRIVILEGE,
    );

    // The highest ID would end the chain of every realm.
    await expect(
      idp.query(
        insert
          .replace('(realm_id', '(id, realm_id')
          .replace('VALUES ($1', 'OVERRIDING SYSTEM VALUE VALUES (9223372036854775807, $1'),
        [realmId, null, hash],
      ),
    ).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);

    // The chain cannot fork: one first event per realm, one successor per event.
    await idp.query(insert, [realmId, hash, Buffer.alloc(32, 2)]);
    for (const previous of [null, hash]) {
      await expect(
        idp.query(insert, [realmId, previous, Buffer.alloc(32, 3)]),
      ).rejects.toMatchObject(UNIQUE_VIOLATION);
    }
  });

  it('refuses credentials, tokens and roles that cross realms', async () => {
    const [realmA, realmB] = [await realm('realm-a'), await realm('realm-b')];
    const alice = await user(realmA, 'alice@example.test');
    const roleB = await id('INSERT INTO roles (realm_id, name) VALUES ($1, $2) RETURNING id', [
      realmB,
      'admin',
    ]);
    const soon = new Date(Date.now() + 60_000);
    const token = Buffer.alloc(32);
    const crossing: readonly [string, unknown[]][] = [
      ['INSERT INTO password_credentials (realm_id, user_id, hash) VALUES ($1, $2, $3)', ['x']],
      [
        'INSERT INTO totp_credentials (realm_id, user_id, secret_enc, label) VALUES ($1, $2, $3, $4)',
        [token, 'phone'],
      ],
      [
        "INSERT INTO email_tokens (realm_id, user_id, purpose, token_hash, expires_at, email) VALUES ($1, $2, $3, $4, $5, 'alice@example.test')",
        ['verify_email', token, soon],
      ],
      [
        "INSERT INTO oidc_payloads (realm_id, user_id, type, id_hash, payload_enc) VALUES ($1, $2, 'Session', $3, '')",
        [token],
      ],
      ['INSERT INTO user_roles (realm_id, user_id, role_id) VALUES ($1, $2, $3)', [roleB]],
    ];
    for (const [statement, values] of crossing) {
      await expect(
        owner.query(statement, [realmB, alice, ...values]),
        statement,
      ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
    }
    // Alice's own realm with a role of the other one.
    await expect(
      owner.query('INSERT INTO user_roles (realm_id, user_id, role_id) VALUES ($1, $2, $3)', [
        realmA,
        alice,
        roleB,
      ]),
    ).rejects.toMatchObject(FOREIGN_KEY_VIOLATION);
  });

  it('keeps e-mail addresses unique per realm whatever their case, and deletes credentials with the user', async () => {
    const [realmA, realmB] = [await realm('mail-a'), await realm('mail-b')];
    const bob = await user(realmA, 'Bob@Example.test');
    await expect(user(realmA, 'bob@example.TEST')).rejects.toMatchObject(UNIQUE_VIOLATION);
    await user(realmB, 'bob@example.test');

    await owner.query(
      "INSERT INTO password_credentials (realm_id, user_id, hash) VALUES ($1, $2, 'x')",
      [realmA, bob],
    );
    const admin = await connect('vrata_admin');
    await admin.query('DELETE FROM users WHERE id = $1', [bob]);
    const left = await owner.query('SELECT 1 FROM password_credentials WHERE user_id = $1', [bob]);
    expect(left.rowCount).toBe(0);
  });

  it('lets the worker purge expired payloads without reading them', async () => {
    const realmId = await realm('purge');
    const [old, current] = [Buffer.alloc(32, 1), Buffer.alloc(32, 2)];
    await owner.query(
      `INSERT INTO oidc_payloads (realm_id, type, id_hash, payload_enc, expires_at)
       VALUES ($1, 'Session', $2, '', now() - interval '1 minute'),
              ($1, 'Session', $3, '', now() + interval '1 minute')`,
      [realmId, old, current],
    );
    const worker = await connect('vrata_worker');
    await expect(worker.query('SELECT payload_enc FROM oidc_payloads')).rejects.toMatchObject(
      INSUFFICIENT_PRIVILEGE,
    );
    await worker.query('DELETE FROM oidc_payloads WHERE expires_at < now()');
    const { rows } = await owner.query('SELECT id_hash FROM oidc_payloads WHERE realm_id = $1', [
      realmId,
    ]);
    expect(rows).toEqual([{ id_hash: current }]);
  });

  it('reads and writes binary columns as bytes', async () => {
    const realmId = await realm('bytes');
    const userId = await user(realmId, 'bytes@example.test');
    const { totpCredentials } = schema;
    const db = drizzle(owner);
    // A view into a larger buffer, with bytes that are not valid UTF-8.
    const secret = new Uint8Array([9, 9, 0, 255, 128, 10, 9]).subarray(2, 6);
    await db.insert(totpCredentials).values({
      realm_id: realmId,
      user_id: userId,
      secret_enc: secret,
      label: 'phone',
    });
    const rows = await db
      .select({ secret: totpCredentials.secret_enc })
      .from(totpCredentials)
      .where(eq(totpCredentials.user_id, userId));
    expect(rows).toEqual([{ secret: new Uint8Array([0, 255, 128, 10]) }]);
  });

  const tables = Object.values(schema).filter((table) => is(table, PgTable));

  it('matches the foreign keys of the Drizzle schema', async () => {
    const expected = tables.flatMap((table) => {
      const { name, foreignKeys } = getTableConfig(table);
      return foreignKeys.map((key) => {
        const { columns, foreignColumns, foreignTable } = key.reference();
        const names = (list: readonly { name: string }[]) => list.map((c) => c.name).join(',');
        const target = getTableConfig(foreignTable).name;
        return `${name}(${names(columns)}) ${target}(${names(foreignColumns)}) ${key.onDelete ?? 'no action'}`;
      });
    });
    const { rows } = await owner.query<{ line: string }>(
      `SELECT format('%s(%s) %s(%s) %s', src.relname, cols(k.conrelid, k.conkey), dst.relname,
                     cols(k.confrelid, k.confkey),
                     CASE k.confdeltype WHEN 'a' THEN 'no action' WHEN 'c' THEN 'cascade' ELSE 'other' END) AS line
       FROM pg_constraint k JOIN pg_class src ON src.oid = k.conrelid
            JOIN pg_class dst ON dst.oid = k.confrelid
       WHERE k.contype = 'f' AND k.connamespace = 'vrata'::regnamespace`.replaceAll(
        /cols\((k\.\w+), (k\.\w+)\)/g,
        `(SELECT string_agg(a.attname, ',' ORDER BY n.position)
          FROM unnest($2) WITH ORDINALITY AS n (attnum, position)
               JOIN pg_attribute a ON a.attrelid = $1 AND a.attnum = n.attnum)`,
      ),
    );
    expect(rows.map(({ line }) => line).sort()).toEqual(expected.sort());
  });

  it('has every constraint and index of the Drizzle schema, and no other', async () => {
    const expected = tables.flatMap((table) => {
      const config = getTableConfig(table);
      const named = [
        ...config.checks.map((check) => check.name),
        ...config.uniqueConstraints.map((constraint) => constraint.getName()),
        ...config.primaryKeys.map((key) => key.getName()),
        ...config.indexes.map((index) => index.config.name),
        ...config.columns.filter((c) => c.primary).map(() => `${config.name}_pkey`),
        ...config.columns.filter((c) => c.isUnique).map((c) => c.uniqueName),
      ];
      return named.map((name) => `${config.name}.${String(name)}`);
    });
    const { rows } = await owner.query<{ line: string }>(
      `SELECT c.relname || '.' || k.conname AS line FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
         WHERE k.connamespace = 'vrata'::regnamespace AND k.contype IN ('c', 'u', 'p')
           AND c.relname <> 'schema_migrations'
       UNION
       SELECT tablename || '.' || indexname FROM pg_indexes
         WHERE schemaname = 'vrata' AND tablename <> 'schema_migrations'`,
    );
    expect(rows.map(({ line }) => line).sort()).toEqual(expected.sort());
  });

  it('matches the Drizzle schema column by column', async () => {
    const expected = tables.flatMap((table) => {
      const { name, columns } = getTableConfig(table);
      return columns.map((c) => `${name}.${c.name} ${c.getSQLType()} ${String(c.notNull)}`);
    });
    const { rows } = await owner.query<{ line: string }>(
      `SELECT format('%s.%s %s %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
                     CASE WHEN a.attnotnull THEN 'true' ELSE 'false' END) AS line
       FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
       WHERE c.relnamespace = 'vrata'::regnamespace AND c.relkind = 'r'
         AND a.attnum > 0 AND NOT a.attisdropped AND c.relname <> 'schema_migrations'`,
    );
    expect(rows.map(({ line }) => line).sort()).toEqual(expected.sort());
  });
});
