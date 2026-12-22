// SPDX-License-Identifier: Apache-2.0
// Entry point of the one-off `migrate` job (compose files, `pnpm db:migrate`): applies pending
// migrations as vrata_owner and exits. Services never migrate at start-up (data-model.md).

import { loadConfigOrExit, migrateConfig } from '@vrata/config';
import { createLogger } from '@vrata/logger';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { runMigrations } from './run-migrations.js';

const config = loadConfigOrExit(migrateConfig);
const logger = createLogger({ service: 'migrate', level: config.logLevel });
const client = new pg.Client({
  host: config.database.host,
  port: config.database.port,
  database: config.database.name,
  user: config.database.user,
  password: config.database.password.reveal(),
  application_name: 'vrata-migrate',
  connectionTimeoutMillis: 10_000,
});
// Without a listener a lost connection ends the process with a raw stack trace.
client.on('error', (error) => {
  logger.error({ err: error }, 'database connection lost');
});
try {
  await client.connect();
  const db = drizzle({ client });
  await runMigrations(db, (options) => migrate(db, options));
  logger.info('migrations are up to date');
} catch (error) {
  logger.fatal({ err: error }, 'migration failed');
  process.exitCode = 1;
} finally {
  await client.end();
}
