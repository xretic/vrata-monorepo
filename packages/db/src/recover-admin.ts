// SPDX-License-Identifier: Apache-2.0
// Entry point of the one-off job for an administrator who cannot sign in any more (vrata_owner), see
// docs/architecture/deployment.md#locked-out-administrator.

import { loadConfigOrExit, recoverAdminConfig } from '@vrata/config';
import { createLogger } from '@vrata/logger';
import { createDatabase } from './client.js';
import { runRecovery } from './recover-admin-report.js';
import { recoverAdmin } from './repositories/admin-recovery.js';

const config = loadConfigOrExit(recoverAdminConfig);
const database = createDatabase(config.database, {
  maxConnections: 1,
  applicationName: 'vrata-recover-admin',
});
try {
  process.exitCode = await runRecovery(process.argv.slice(2), {
    recover: (email) => recoverAdmin(database.db, email),
    systemRealmUrl: `${config.publicAuthUrl}/realms/system`,
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  });
} catch (error) {
  // Through the redacting logger: a raw database error prints the bound parameters.
  createLogger({ service: 'recover-admin', level: config.logLevel }).fatal(
    { err: error },
    'recovery failed',
  );
  process.exitCode = 1;
} finally {
  await database.close();
}
