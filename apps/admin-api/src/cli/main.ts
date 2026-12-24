// SPDX-License-Identifier: Apache-2.0
// `vrata` maintenance CLI for operators. Connects with the admin-api configuration (role
// vrata_admin). The commands are in USAGE.

import { createInterface } from 'node:readline';
import { adminApiConfig, loadConfigOrExit } from '@vrata/config';
import {
  bootstrapOwner,
  createDatabase,
  listSigningKeys,
  revokeSigningKeys,
  verifyAllAuditChains,
} from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { parseAnchors } from '../audit/anchors.js';
import { parseBootstrapArgs, runAdminBootstrap } from './admin-bootstrap.js';
import { reportAuditChains } from './audit-verify.js';
import { parseKeysArgs, runKeys } from './keys.js';

const USAGE = `usage:
  vrata audit verify
  vrata audit verify --anchors < <file with lines of the admin-api log>
  vrata admin bootstrap --email <address>
  vrata keys list --realm <realm>
  vrata keys revoke --realm <realm> --kid <key id>
  vrata keys revoke --realm <realm> --all`;

const out = (line: string) => process.stdout.write(`${line}\n`);
const err = (line: string) => process.stderr.write(`${line}\n`);

async function main(args: readonly string[]): Promise<number> {
  const [group, command, ...rest] = args;
  const withAnchors = rest.length === 1 && rest[0] === '--anchors';
  const audit = group === 'audit' && command === 'verify' && (rest.length === 0 || withAnchors);
  const address =
    group === 'admin' && command === 'bootstrap' ? parseBootstrapArgs(rest) : undefined;
  const keys = group === 'keys' ? parseKeysArgs(args.slice(1)) : undefined;
  if (!audit && address === undefined && keys === undefined) {
    err(USAGE);
    return 2;
  }
  const anchors =
    audit && withAnchors ? await parseAnchors(createInterface({ input: process.stdin })) : [];
  // An empty file must not look like a comparison that went well.
  if (withAnchors && audit && anchors.length === 0) {
    err('no anchors in the input: expected lines with "audit anchor" of the admin-api log');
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
    if (keys !== undefined) {
      return await runKeys(keys, {
        list: (realm) => listSigningKeys(database.db, realm),
        revoke: (realm, selection) => revokeSigningKeys(database.db, realm, selection),
        publicAuthUrl: new URL(config.adminIssuer).origin,
        out,
        err,
      });
    }
    const reports = await verifyAllAuditChains(database.db, anchors);
    if (withAnchors) err(`compared with ${String(anchors.length)} anchor(s)`);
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
