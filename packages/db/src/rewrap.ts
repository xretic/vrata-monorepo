// SPDX-License-Identifier: Apache-2.0
// Entry point of the one-off `rewrap` job (vrata_owner and the KEK file), see
// docs/security/kek-rotation.md. Without `--apply` it only reports.

import { loadConfigOrExit, rewrapConfig } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import { createDatabase } from './client.js';
import { kekUse, rewrapSecrets } from './repositories/rewrap.js';
import { runRewrap } from './rewrap-report.js';

const config = loadConfigOrExit(rewrapConfig);
const database = createDatabase(config.database, {
  maxConnections: 1,
  applicationName: 'vrata-rewrap',
});
try {
  const keyring = loadKeyringFile(config.kekFile);
  process.exitCode = await runRewrap(process.argv.slice(2), {
    keyring,
    use: () => kekUse(database.db),
    rewrap: () => rewrapSecrets(database.db, keyring),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  });
} catch (error) {
  // Through the redacting logger: a raw database error prints the bound parameters.
  createLogger({ service: 'rewrap', level: config.logLevel }).fatal(
    { err: error },
    'rewrap failed',
  );
  process.exitCode = 1;
} finally {
  await database.close();
}
