// SPDX-License-Identifier: Apache-2.0
// Entry point of the one-off `console-client` job (vrata_owner and the KEK file), which runs after
// the migrations at every start, see docs/architecture/deployment.md#the-console-client.

import { consoleClientConfig, loadConfigOrExit } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import { createDatabase } from './client.js';
import { putConsoleClient } from './repositories/console-client.js';

const config = loadConfigOrExit(consoleClientConfig);
const logger = createLogger({ service: 'console-client', level: config.logLevel });
const database = createDatabase(config.database, {
	maxConnections: 1,
	applicationName: 'vrata-console-client',
});
try {
	const result = await putConsoleClient(database.db, loadKeyringFile(config.kekFile), {
		url: config.publicConsoleUrl,
		secret: config.consoleClientSecret.reveal(),
	});
	logger.info({ result }, 'console client');
} catch (error) {
	// Through the redacting logger: a raw database error prints the bound parameters.
	logger.fatal({ err: error }, 'console client failed');
	process.exitCode = 1;
} finally {
	await database.close();
}
