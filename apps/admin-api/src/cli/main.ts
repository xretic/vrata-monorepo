// SPDX-License-Identifier: Apache-2.0
// `vrata` maintenance CLI for operators. Connects with the admin-api configuration (role
// vrata_admin). Commands: `audit verify`.

import { adminApiConfig, loadConfigOrExit } from '@vrata/config';
import { createDatabase, verifyAllAuditChains } from '@vrata/db';
import { reportAuditChains } from './audit-verify.js';

const USAGE = 'usage: vrata audit verify';

async function main(args: readonly string[]): Promise<number> {
  if (args.join(' ') !== 'audit verify') {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const config = loadConfigOrExit(adminApiConfig);
  const database = createDatabase(config.database, {
    maxConnections: 1,
    applicationName: 'vrata-cli',
  });
  try {
    const reports = await verifyAllAuditChains(database.db);
    return reportAuditChains(reports, (line) => process.stdout.write(`${line}\n`));
  } finally {
    await database.close();
  }
}

process.exitCode = await main(process.argv.slice(2));
