// SPDX-License-Identifier: Apache-2.0
// Shows undelivered events, starts dead ones again or drops them (docs/architecture/deployment.md#e-mail):
//
//   pnpm outbox [--retry | --discard]                                       development
//   docker compose run --rm worker dist/outbox.js [--retry | --discard]     production

import { loadConfigOrExit, workerConfig } from '@vrata/config';
import { createDatabase, discardDeadEvents, outboxBacklog, retryDeadEvents } from '@vrata/db';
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
		discard: () => discardDeadEvents(database.db),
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
