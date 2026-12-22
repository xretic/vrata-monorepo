// SPDX-License-Identifier: Apache-2.0
// Entry point of `pnpm db:seed` (B1.3): development data, see repositories/dev-seed.ts. Prints the
// passwords of new users to the terminal, the only place where they exist.

import { loadConfigOrExit, seedConfig } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import { createDatabase } from './client.js';
import { seedDevelopment } from './repositories/dev-seed.js';

const NEW_PASSWORDS = '--new-passwords';
const print = (line: string) => process.stdout.write(`${line}\n`);

async function main(args: readonly string[]): Promise<number> {
  if (args.some((arg) => arg !== NEW_PASSWORDS)) {
    process.stderr.write(`usage: pnpm db:seed [${NEW_PASSWORDS}]\n`);
    return 2;
  }
  const config = loadConfigOrExit(seedConfig);
  const logger = createLogger({ service: 'seed', level: config.logLevel });
  const database = createDatabase(config.database, {
    maxConnections: 1,
    applicationName: 'vrata-seed',
  });
  try {
    const { users } = await seedDevelopment(database.db, loadKeyringFile(config.kekFile), {
      consoleUrl: config.publicConsoleUrl,
      demoUrl: config.publicDemoUrl,
      consoleSecret: config.consoleClientSecret.reveal(),
      demoSecret: config.demoClientSecret.reveal(),
      newPasswords: args.includes(NEW_PASSWORDS),
    });
    print(`Clients: console (${config.publicConsoleUrl}), demo-rp (${config.publicDemoUrl})`);
    for (const { email, password } of users) {
      print(`${email}: ${password ?? `password unchanged (${NEW_PASSWORDS} sets another)`}`);
    }
    print('First administrator: pnpm vrata admin bootstrap --email you@example.test');
    return 0;
  } catch (error) {
    // Through the redacting logger: a raw database error prints the bound parameters.
    logger.fatal({ err: error }, 'seed failed');
    return 1;
  } finally {
    await database.close();
  }
}

process.exitCode = await main(process.argv.slice(2));
