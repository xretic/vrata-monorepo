#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs a backend command on the host against the development stack (`docker compose up -d`):
//
//   pnpm dev                        idp, admin-api and worker, restarted when their code changes
//   pnpm db:migrate                 apply migrations (vrata_owner)
//   pnpm db:seed                    development data, see packages/db/src/repositories/dev-seed.ts
//   pnpm admin:recover --email …    new start for an administrator who cannot sign in
//   pnpm db:rewrap [--apply]        secrets to the newest KEK (docs/security/kek-rotation.md)
//   pnpm vrata admin bootstrap …    the operator CLI (vrata_admin)
//   pnpm outbox [--retry]           undelivered events; start dead ones again
//   pnpm mail:test <address>        one test e-mail with the settings of the worker
//
// Builds the package first and gives the command the environment that compose.apps.yaml gives its containers.
// Variables of the shell win over .env, .env wins over the defaults here; the database role and its
// password belong to the command. Deployments run the same files in containers, never this script.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const COMMANDS = {
  // Services: the `dev` scripts of the apps, which turbo starts in the directory of the app.
  idp: { package: '@vrata/idp', file: 'apps/idp/dist/main.js', role: 'idp', watch: true },
  'admin-api': {
    package: '@vrata/admin-api',
    file: 'apps/admin-api/dist/main.js',
    role: 'admin',
    watch: true,
  },
  worker: {
    package: '@vrata/worker',
    file: 'apps/worker/dist/main.js',
    role: 'worker',
    watch: true,
  },
  migrate: { package: '@vrata/db', file: 'packages/db/dist/migrate.js', role: 'owner' },
  seed: { package: '@vrata/db', file: 'packages/db/dist/seed.js', role: 'owner' },
  'recover-admin': {
    package: '@vrata/db',
    file: 'packages/db/dist/recover-admin.js',
    role: 'owner',
  },
  rewrap: { package: '@vrata/db', file: 'packages/db/dist/rewrap.js', role: 'owner' },
  vrata: { package: '@vrata/admin-api', file: 'apps/admin-api/dist/cli/main.js', role: 'admin' },
  outbox: { package: '@vrata/worker', file: 'apps/worker/dist/outbox.js', role: 'worker' },
  'mail-test': { package: '@vrata/worker', file: 'apps/worker/dist/send-test.js', role: 'worker' },
};

const root = path.dirname(import.meta.dirname);
const [commandName = '', ...args] = process.argv.slice(2);
const command = Object.hasOwn(COMMANDS, commandName) ? COMMANDS[commandName] : undefined;
if (command === undefined) {
  console.error(`usage: node scripts/dev-run.mjs ${Object.keys(COMMANDS).join('|')} …`);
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
  VRATA_COOKIE_KEYS_FILE: secret('cookie_keys'),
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
  'VRATA_COOKIE_KEYS',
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

/** Compiles the service whenever its source changes, and restarts it whenever `dist` does. */
function watch() {
  const directory = path.join(root, path.dirname(path.dirname(command.file)));
  const tsc = [path.join(directory, 'node_modules', 'typescript', 'bin', 'tsc')];
  tsc.push('-p', path.join(directory, 'tsconfig.build.json'), '--preserveWatchOutput');
  // Turbo has built the packages it needs (`dependsOn`), not the service itself.
  if (run(tsc[0], tsc.slice(1), { stdio: 'inherit' }) !== 0) process.exit(1);
  const start = (parameters, options) =>
    spawn(process.execPath, parameters, { cwd: root, stdio: 'inherit', ...options });
  const children = [
    start([...tsc, '--watch']),
    start(['--watch', '--watch-preserve-output', '--enable-source-maps', command.file], { env }),
  ];
  const stop = () => {
    for (const child of children) child.kill('SIGTERM');
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
  for (const child of children) {
    child.on('exit', (code) => {
      process.exitCode ??= code ?? 0;
      stop();
    });
  }
}

if (command.watch) watch();
else runOnce();

function runOnce() {
  // Its output matters only when it fails.
  const build = ['run', 'build', `--filter=${command.package}`, '--output-logs=errors-only'];
  if (run('scripts/turbo.mjs', build, { stdio: ['ignore', 'ignore', 'inherit'] }) !== 0) {
    run('scripts/turbo.mjs', build, { stdio: 'inherit' });
    process.exit(1);
  }
  process.exit(run(command.file, args, { stdio: 'inherit', env }));
}
