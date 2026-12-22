// SPDX-License-Identifier: Apache-2.0
// `vrata` maintenance CLI for operators. Connects with the admin-api configuration (role
// vrata_admin). Commands: `audit verify`, `admin bootstrap --email <address>`.

import { adminApiConfig, loadConfigOrExit } from '@vrata/config';
import { bootstrapOwner, createDatabase, verifyAllAuditChains } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { parseBootstrapArgs, runAdminBootstrap } from './admin-bootstrap.js';
import { reportAuditChains } from './audit-verify.js';

const USAGE = 'usage: vrata audit verify | vrata admin bootstrap --email <address>';

const out = (line: string) => process.stdout.write(`${line}\n`);
const err = (line: string) => process.stderr.write(`${line}\n`);

async function main(args: readonly string[]): Promise<number> {
  const [group, command, ...rest] = args;
  const audit = group === 'audit' && command === 'verify' && rest.length === 0;
  const address =
    group === 'admin' && command === 'bootstrap' ? parseBootstrapArgs(rest) : undefined;
  if (!audit && address === undefined) {
    err(USAGE);
    return 2;
  }
  const config = loadConfigOrExit(adminApiConfig);
  const database = createDatabase(config.database, {
    maxConnections: 1,
    applicationName: 'vrata-cli',
  });
  try {
    if (address !== undefined) {
      return await runAdminBootstrap(address, {
        bootstrap: (email) => bootstrapOwner(database.db, email),
        systemRealmUrl: config.adminIssuer,
        out,
        err,
      });
    }
    const reports = await verifyAllAuditChains(database.db);
    return reportAuditChains(reports, out);
  } finally {
    await database.close();
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Through the redacting logger: a raw database error prints the bound parameters
  // (SEC-DATA-03).
  createLogger({ service: 'vrata-cli', level: 'error' }).fatal({ err: error }, 'command failed');
  process.exitCode = 1;
}
