// SPDX-License-Identifier: Apache-2.0
// Applies migrations/*.sql in order. drizzle-orm's own migrator does not fit: it starts with
// CREATE SCHEMA, which vrata_owner may not do, has no lock against a second run, and does not
// notice that an applied file was changed.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { sha256 } from '@vrata/crypto';
import pg, { type ClientBase } from 'pg';

export interface Migration {
  readonly tag: string;
  readonly sql: string;
  readonly hash: string;
}

export interface MigrationResult {
  readonly applied: readonly string[];
  /** Applied earlier by a newer release; left alone so that a rollback still deploys. */
  readonly unknown: readonly string[];
}

const OWNER = 'vrata_owner';
/** Any constant works, as long as every migration job uses the same one. */
const ADVISORY_LOCK = 7_246_318_001;
const JOB_LOCK_TIMEOUT_S = 120;

/** Reads 0000_name.sql, 0001_name.sql, …; a gap or a stray file is an error. */
export async function readMigrations(folder: string): Promise<readonly Migration[]> {
  const files = (await readdir(folder)).filter((name) => name !== 'meta').sort();
  return Promise.all(
    files.map(async (file, index) => {
      const number = String(index).padStart(4, '0');
      if (!new RegExp(`^${number}_[a-z0-9_]+\\.sql$`).test(file)) {
        throw new Error(`migrations: expected ${number}_<name>.sql, found ${file}`);
      }
      const sql = await readFile(path.join(folder, file), 'utf8');
      return {
        tag: file.slice(0, -'.sql'.length),
        sql,
        hash: Buffer.from(sha256(sql)).toString('hex'),
      };
    }),
  );
}

/**
 * Runs the migrations that the database does not have yet, each in its own transaction. Safe to
 * start twice at the same time: the second run waits, then finds nothing to do.
 */
export async function migrate(
  client: ClientBase,
  migrations: readonly Migration[],
): Promise<MigrationResult> {
  const { rows } = await client.query<{ user: string }>('SELECT current_user AS user');
  // Another role would own the new tables, and its grants would not be the reviewed ones.
  if (rows[0]?.user !== OWNER) throw new Error(`migrations run as ${OWNER} only`);

  await client.query('SET search_path = vrata');
  // Long enough for another migration job to finish, but not forever: any role can take this
  // lock, and must not be able to hold up a deployment without a word.
  await client.query(`SET lock_timeout = '${String(JOB_LOCK_TIMEOUT_S)}s'`);
  await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK]).catch((error: unknown) => {
    throw failure('another session holds the migration lock', error);
  });
  try {
    // A migration that cannot get its lock fails, instead of queueing every query behind it.
    await client.query("SET lock_timeout = '10s'");
    await client.query(
      `CREATE TABLE IF NOT EXISTS vrata.schema_migrations (
         tag text PRIMARY KEY,
         hash text NOT NULL,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const done = await client.query<{ tag: string; hash: string }>(
      'SELECT tag, hash FROM vrata.schema_migrations ORDER BY tag',
    );
    for (const [index, row] of done.rows.slice(0, migrations.length).entries()) {
      if (migrations[index]?.tag !== row.tag || migrations[index].hash !== row.hash) {
        throw new Error(`migration ${row.tag} was applied with other content or in another order`);
      }
    }
    const pending = migrations.slice(done.rows.length);
    for (const migration of pending) await apply(client, migration);
    return {
      applied: pending.map(({ tag }) => tag),
      unknown: done.rows.slice(migrations.length).map(({ tag }) => tag),
    };
  } finally {
    // Best effort: the lock ends with the session anyway, and the first error must survive.
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK]).catch(() => undefined);
  }
}

async function apply(client: ClientBase, { tag, sql, hash }: Migration): Promise<void> {
  await client.query('BEGIN');
  try {
    const before = await transactionId(client);
    await client.query(sql);
    if ((await transactionId(client)) !== before) {
      throw new OwnTransactionError();
    }
    await client.query('INSERT INTO vrata.schema_migrations (tag, hash) VALUES ($1, $2)', [
      tag,
      hash,
    ]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof OwnTransactionError) {
      throw new Error(
        `migration ${tag} contains COMMIT or ROLLBACK: part of it may be applied, check the database`,
        { cause: error },
      );
    }
    throw failure(`migration ${tag} failed and was rolled back`, error);
  }
}

/** The file ended the transaction it runs in, so a rollback no longer undoes all of it. */
class OwnTransactionError extends Error {}

async function transactionId(client: ClientBase): Promise<string | undefined> {
  const { rows } = await client.query<{ id: string }>('SELECT pg_current_xact_id()::text AS id');
  return rows[0]?.id;
}

/**
 * Puts PostgreSQL's reason into the message, because the logger does not print `cause`. Its
 * `detail` is left out on purpose: it can quote row values such as e-mail addresses.
 */
function failure(what: string, cause: unknown): Error {
  const state = cause instanceof pg.DatabaseError ? `SQLSTATE ${String(cause.code)}, ` : '';
  const reason = cause instanceof Error ? cause.message : 'unknown error';
  return new Error(`${what}: ${state}${reason}`, { cause });
}
