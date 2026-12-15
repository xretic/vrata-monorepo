// SPDX-License-Identifier: Apache-2.0
// A fresh database for one test file: PGlite (PostgreSQL compiled to WASM, in-process, no Docker)
// with the SQL block of infra/postgres/init/10-roles.sh (roles made NOLOGIN) and every migration
// applied as vrata_owner, exactly like the migrate job. PGlite runs a newer PostgreSQL major than
// production (18); the Testcontainers suite (B0.5) repeats these tests on PostgreSQL 18.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Database } from '../src/repositories/audit.js';

export const APP_ROLES = ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const;
export type AppRole = (typeof APP_ROLES)[number];
type DbRole = AppRole | 'vrata_owner';

export interface TestDatabase {
  readonly pg: PGlite;
  /** Drizzle over the same connection: queries run as whatever role is current. */
  readonly db: Database;
  /** Runs `work` as `role` with search_path `vrata`, like a service connection. */
  as<T>(role: DbRole, work: () => Promise<T>): Promise<T>;
  scalar<T>(query: string, params?: unknown[]): Promise<T>;
  close(): Promise<void>;
}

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

export async function createTestDatabase(): Promise<TestDatabase> {
  const pg = await PGlite.create({ extensions: { citext } });

  async function scalar<T>(query: string, params: unknown[] = []): Promise<T> {
    const result = await pg.query<{ value: T }>(query, params);
    const row = result.rows[0];
    if (row === undefined) throw new Error(`no row: ${query}`);
    return row.value;
  }

  async function as<T>(role: DbRole, work: () => Promise<T>): Promise<T> {
    await pg.exec(`SET ROLE ${role}; SET search_path = vrata;`);
    try {
      return await work();
    } finally {
      await pg.exec('RESET ROLE; RESET search_path;');
    }
  }

  await pg.exec(initSql(await scalar<string>('select current_database() as value')));
  const db = drizzle({ client: pg });
  await as('vrata_owner', () =>
    migrate(db, {
      migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
      migrationsSchema: 'vrata',
      migrationsTable: '__drizzle_migrations',
    }),
  );
  return { pg, db, as, scalar, close: () => pg.close() };
}
