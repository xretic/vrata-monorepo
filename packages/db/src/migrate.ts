// SPDX-License-Identifier: Apache-2.0
// Entry point of the one-off `migrate` job (compose.apps.yaml, compose.prod.yaml). Services never
// run migrations and never learn the password of vrata_owner.

import { fileURLToPath } from 'node:url';
import { loadConfigOrExit, migrateConfig } from '@vrata/config';
import { createLogger } from '@vrata/logger';
import pg from 'pg';
import { migrate, readMigrations } from './migrator.js';

const { database, logLevel } = loadConfigOrExit(migrateConfig);
const logger = createLogger({ service: 'migrate', level: logLevel });
const client = new pg.Client({
  host: database.host,
  port: database.port,
  database: database.name,
  user: database.user,
  password: database.password.reveal(),
  application_name: 'vrata-migrate',
  connectionTimeoutMillis: 10_000,
});

// Without a listener a lost connection would end the process outside the logger. The query that
// was running fails as well and is reported below.
client.on('error', (error) => {
  logger.error({ err: error }, 'database connection lost');
});

try {
  await client.connect();
  const folder = fileURLToPath(new URL('../migrations', import.meta.url));
  const result = await migrate(client, await readMigrations(folder));
  logger.info({ ...result }, 'migrations finished');
} catch (error) {
  logger.fatal({ err: error }, 'migrations failed');
  process.exitCode = 1;
} finally {
  await client.end();
}
