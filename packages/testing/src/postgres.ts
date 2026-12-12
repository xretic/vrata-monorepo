// SPDX-License-Identifier: Apache-2.0
// PostgreSQL 18 as compose.yaml runs it: the same image, SCRAM authentication and
// infra/postgres/init, so the roles, schema and extensions are the real ones (SEC-DATA-02).

import { randomToken } from '@vrata/crypto';
import { startContainer } from './docker.js';
import { infra, secretsFolder } from './files.js';

/** As in compose.yaml and compose.prod.yaml; files.test.ts fails when they differ. */
export const POSTGRES_IMAGE = 'postgres:18-alpine';
export const POSTGRES_AUTH = '--auth-host=scram-sha-256';
const DATABASE = 'vrata';
const PORT = 5432;

/** Roles created by infra/postgres/init (docs/architecture/data-model.md#database-roles). */
export type DatabaseRole = 'vrata_owner' | 'vrata_idp' | 'vrata_admin' | 'vrata_worker';

export type SqlResult =
  | { readonly ok: true; readonly output: string }
  /** `sqlState` is the five-character error code, e.g. 42501 for a missing privilege. */
  | { readonly ok: false; readonly sqlState: string | undefined; readonly message: string };

export interface TestPostgres {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  /** Generated for this container. */
  readonly passwords: Readonly<Record<DatabaseRole, string>>;
  /**
   * Runs SQL with psql over TCP, authenticated as `role` (with its own password unless another
   * is given). Output: rows, columns split by `|`.
   */
  sql(role: DatabaseRole, statement: string, password?: string): Promise<SqlResult>;
  stop(): Promise<void>;
}

export async function startPostgres(): Promise<TestPostgres> {
  const passwords: Readonly<Record<DatabaseRole, string>> = {
    vrata_owner: randomToken(),
    vrata_idp: randomToken(),
    vrata_admin: randomToken(),
    vrata_worker: randomToken(),
  };
  const secrets = await secretsFolder({
    pg_superuser: randomToken(),
    pg_owner: passwords.vrata_owner,
    pg_idp: passwords.vrata_idp,
    pg_admin: passwords.vrata_admin,
    pg_worker: passwords.vrata_worker,
  });
  try {
    const container = await startContainer({
      image: POSTGRES_IMAGE,
      port: PORT,
      mounts: {
        [secrets.path]: '/run/secrets',
        [infra('postgres/init')]: '/docker-entrypoint-initdb.d',
      },
      env: {
        POSTGRES_DB: DATABASE,
        POSTGRES_USER: 'vrata_superuser',
        POSTGRES_PASSWORD_FILE: '/run/secrets/pg_superuser',
        POSTGRES_INITDB_ARGS: POSTGRES_AUTH,
      },
      // Data is thrown away with the container.
      command: ['postgres', '-c', 'fsync=off', '-c', 'full_page_writes=off'],
      // Over TCP: the temporary server that runs the init scripts listens on a socket only.
      ready: ['pg_isready', '--host=127.0.0.1', '--username=vrata_superuser'],
    });
    return {
      host: '127.0.0.1',
      port: container.port,
      database: DATABASE,
      passwords,
      sql: async (role, statement, password = passwords[role]) => {
        const { ok, stdout, stderr } = await container.exec([
          'env',
          `PGPASSWORD=${password}`,
          'psql',
          '--no-psqlrc',
          '--quiet',
          '--no-align',
          '--tuples-only',
          '--set=ON_ERROR_STOP=1',
          '--set=VERBOSITY=verbose',
          '--host=127.0.0.1',
          `--username=${role}`,
          `--dbname=${DATABASE}`,
          `--command=${statement}`,
        ]);
        if (ok) return { ok, output: stdout.trim() };
        return { ok, sqlState: /ERROR:\s+([0-9A-Z]{5}):/.exec(stderr)?.[1], message: stderr };
      },
      stop: async () => {
        try {
          await container.stop();
        } finally {
          await secrets.remove();
        }
      },
    };
  } catch (error) {
    await secrets.remove();
    throw error;
  }
}
