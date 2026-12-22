// SPDX-License-Identifier: Apache-2.0
// Applies the committed migrations. The database must be a single connection: the advisory lock
// that keeps two migrate jobs apart belongs to it.

import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import type { MigrationConfig } from 'drizzle-orm/migrator';
import type { Database } from './repositories/audit.js';

const LOCK = 'vrata.migrations';

const MIGRATIONS: MigrationConfig = Object.freeze({
  // `migrations/` next to `dist/` (or `src/`): part of the published package.
  migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
  migrationsSchema: 'vrata',
  migrationsTable: '__drizzle_migrations',
});

/**
 * Runs as vrata_owner. A second job waits for the first and then finds nothing to do. `migrate` is
 * Drizzle's migrator for the driver of `db`.
 */
export async function runMigrations(
  db: Database,
  migrate: (config: MigrationConfig) => Promise<void>,
): Promise<void> {
  const lock = sql`hashtextextended(${LOCK}, 0)`;
  await db.execute(sql`select pg_advisory_lock(${lock})`);
  try {
    // A schema change that waits for a busy table makes every later query on it wait too, sign-ins
    // included. Give up instead: nothing was applied, and the job can run again. (Set after the
    // advisory lock, which may well take longer.)
    await db.execute(sql`set lock_timeout = '3s'`);
    await migrate(MIGRATIONS);
  } finally {
    await db.execute(sql`reset lock_timeout`);
    await db.execute(sql`select pg_advisory_unlock(${lock})`);
  }
}
