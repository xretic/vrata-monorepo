#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs a one-off backend command on the host against the development stack (`docker compose up -d`):
//
//   pnpm db:migrate                 apply migrations (vrata_owner)
//   pnpm db:seed                    development data, see packages/db/src/repositories/dev-seed.ts
//   pnpm vrata admin bootstrap …    the operator CLI (vrata_admin)
//   pnpm mail:test <address>        one test e-mail with the settings of the worker
//
// Builds the package first and gives it the environment that compose.apps.yaml gives its containers.
// Variables of the shell win over .env, .env wins over the defaults here; the database role and its
// password belong to the command. Deployments run the same files in containers, never this script.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const COMMANDS = {
  migrate: { package: '@vrata/db', file: 'packages/db/dist/migrate.js', role: 'owner' },
  seed: { package: '@vrata/db', file: 'packages/db/dist/seed.js', role: 'owner' },
  vrata: { package: '@vrata/admin-api', file: 'apps/admin-api/dist/cli/main.js', role: 'admin' },
  'mail-test': { package: '@vrata/worker', file: 'apps/worker/dist/send-test.js', role: 'worker' },
};

const root = process.cwd();
const [commandName = '', ...args] = process.argv.slice(2);
const command = Object.hasOwn(COMMANDS, commandName) ? COMMANDS[commandName] : undefined;
if (command === undefined || !existsSync(path.join(root, 'compose.yaml'))) {
  console.error(
    'usage, from the repository root: node scripts/dev-run.mjs migrate|seed|vrata|mail-test …',
  );
  process.exit(2);
}

const secret = (file) => path.join(root, '.secrets', file);
const shell = { ...process.env };
// Does not overwrite what the shell has set.
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const env = {
  VRATA_ENV: 'development',
  VRATA_PUBLIC_AUTH_URL: 'https://auth.localhost',
  VRATA_PUBLIC_CONSOLE_URL: 'https://console.localhost',
  VRATA_PUBLIC_DEMO_URL: 'https://demo.localhost',
  VRATA_DATABASE_HOST: '127.0.0.1',
  VRATA_DATABASE_PORT: process.env.POSTGRES_PORT ?? '5432',
  VRATA_DATABASE_NAME: process.env.POSTGRES_DB ?? 'vrata',
  VRATA_VALKEY_URL: 'redis://127.0.0.1:6379',
  VRATA_VALKEY_USER: 'vrata',
  VRATA_VALKEY_PASSWORD_FILE: secret('valkey_password'),
  VRATA_KEK_FILE: secret('kek'),
  VRATA_CONSOLE_CLIENT_SECRET_FILE: secret('console_client_secret'),
  VRATA_DEMO_CLIENT_SECRET_FILE: secret('demo_client_secret'),
  VRATA_MAIL_FROM: 'Vrata Dev <no-reply@example.test>',
  // Optional: without this file e-mails go to Mailpit (docs/contributing/dev-setup.md).
  ...(existsSync(secret('resend_api_key'))
    ? { VRATA_RESEND_API_KEY_FILE: secret('resend_api_key') }
    : {}),
  ...process.env,
};
for (const name of [
  'VRATA_CONSOLE_CLIENT_SECRET',
  'VRATA_DEMO_CLIENT_SECRET',
  'VRATA_RESEND_API_KEY',
]) {
  if (process.env[name] && !process.env[`${name}_FILE`]) delete env[`${name}_FILE`];
}
if (env.VRATA_ENV === 'production') {
  console.error('dev-run: VRATA_ENV is production; this script is for development only.');
  process.exit(1);
}
if (shell.VRATA_DATABASE_USER === undefined) {
  env.VRATA_DATABASE_USER = `vrata_${command.role}`;
  env.VRATA_DATABASE_PASSWORD_FILE = secret(`pg_${command.role}`);
  delete env.VRATA_DATABASE_PASSWORD;
}

const run = (file, parameters, options) =>
  spawnSync(process.execPath, [file, ...parameters], { cwd: root, ...options }).status ?? 1;

// Its output matters only when it fails.
const build = ['run', 'build', `--filter=${command.package}`, '--output-logs=errors-only'];
if (run('scripts/turbo.mjs', build, { stdio: ['ignore', 'ignore', 'inherit'] }) !== 0) {
  run('scripts/turbo.mjs', build, { stdio: 'inherit' });
  process.exit(1);
}
process.exit(run(command.file, args, { stdio: 'inherit', env }));
