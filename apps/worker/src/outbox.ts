// SPDX-License-Identifier: Apache-2.0
// Shows undelivered events and starts dead ones again (docs/architecture/deployment.md#e-mail):
//
//   pnpm outbox [--retry]                                                  development
//   docker compose -f compose.prod.yaml run --rm worker dist/outbox.js [--retry]

import { loadConfigOrExit, workerConfig } from '@vrata/config';
import { createDatabase, outboxBacklog, retryDeadEvents } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { runOutbox } from './maintenance/outbox-report.js';

const config = loadConfigOrExit(workerConfig);
const database = createDatabase(config.database, {
  maxConnections: 1,
  applicationName: 'vrata-outbox',
});
try {
  process.exitCode = await runOutbox(process.argv.slice(2), {
    backlog: () => outboxBacklog(database.db),
    retry: () => retryDeadEvents(database.db),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  });
} catch (error) {
  createLogger({ service: 'outbox', level: config.logLevel }).fatal(
    { err: error },
    'outbox failed',
  );
  process.exitCode = 1;
} finally {
  await database.close();
}
