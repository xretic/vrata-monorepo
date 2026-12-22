#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The backend as it is deployed (`pnpm test:system`, and in CI): builds the service images, starts
// them with PostgreSQL, Valkey and Caddy from compose.yaml + compose.apps.yaml, and lets the first
// administrator go from `vrata admin bootstrap` to admin-api (apps/admin-api/integration/journey.ts).
// With `--production` it then starts the same images from compose.prod.yaml, whose secrets are files
// in /etc/vrata/secrets (docs/security/secrets.md); CI does, on a machine of its own.
//
// Compose projects of its own with new volumes: the development database is not touched. Needs
// Docker and `pnpm dev:setup` (TLS certificates), and `docker compose down` first if the
// development stack is running (ports and network).

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const production = process.argv.includes('--production');
const SERVICES = ['idp', 'admin-api', 'worker'];

const needed = ['compose.apps.yaml', 'infra/certs/rootCA.pem', '.secrets/valkey.acl'];
for (const file of production ? [...needed, '/etc/vrata/secrets/kek'] : needed) {
  if (existsSync(path.resolve(root, file))) continue;
  console.error(`${file} not found. Run this from the repository root, after \`pnpm dev:setup\`.`);
  process.exit(1);
}

/** Runs `docker …`; stdout is shown, or returned when `capture` is set. */
function docker(args, { capture = false, env = {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn('docker', args, {
      stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
      env: { ...process.env, ...env },
    });
    let stdout = '';
    child.stdout?.on('data', (chunk) => (stdout += String(chunk)));
    child.on('error', (error) => {
      console.error(`docker: ${error.message}`);
      resolve({ code: 1, stdout });
    });
    child.on('close', (code) => resolve({ code: code ?? 1, stdout }));
  });
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${ok || detail === '' ? '' : `: ${detail}`}`);
  if (!ok) failures += 1;
  return ok;
}

/** One Compose project: starts clean, runs `work`, shows the logs of a failure, and is removed. */
async function withProject(name, files, env, work) {
  const compose = (args, capture = false) =>
    docker(['compose', '-p', name, ...files.flatMap((file) => ['-f', file]), ...args], {
      capture,
      env,
    });
  // Only this project's own containers and volumes.
  const clean = () => compose(['down', '--volumes', '--remove-orphans']);
  await clean();
  const before = failures;
  await work(compose);
  if (failures > before) await compose(['logs', '--no-color', '--tail', '60']);
  await clean();
}

async function checkStop(compose) {
  const started = Date.now();
  await compose(['stop', ...SERVICES]);
  check('services stop in time', Date.now() - started < 10_000);
  const states = await compose(['ps', '--all', '--format', '{{.Service}} {{.ExitCode}}'], true);
  for (const service of SERVICES) {
    const state = states.stdout.split('\n').find((line) => line.startsWith(`${service} `));
    check(`${service} exits cleanly`, state === `${service} 0`, state ?? 'no container');
  }
}

async function journey(compose) {
  const up = await compose(['up', '--build', '--detach', '--wait', 'caddy', ...SERVICES]);
  if (!check('images build, services become ready', up.code === 0)) return;

  /** The CLI in a new container of the admin-api image, with that service's configuration. */
  const run = ['run', '--rm', '--no-deps', '--no-TTY'];
  const vrata = (...args) => compose([...run, 'admin-api', 'dist/cli/main.js', ...args], true);

  // The passwords are of this run only.
  const seed = () => compose(['run', '--rm', '--no-TTY', 'seed'], true);
  const seeded = await seed();
  const password = /^alice@example\.test: ([\w-]{43})$/m.exec(seeded.stdout)?.[1] ?? '';
  if (!check('db:seed creates clients and users', seeded.code === 0 && password !== '')) return;
  const reseeded = await seed();
  check('db:seed can run again', reseeded.code === 0 && !reseeded.stdout.includes(password));

  const bootstrap = await vrata('admin', 'bootstrap', '--email', 'root@example.test');
  const link = bootstrap.stdout.trim().split('\n').at(-1) ?? '';
  if (!check('vrata admin bootstrap prints a link', bootstrap.code === 0)) return;

  const integration = path.join(root, 'apps', 'admin-api', 'integration');
  const clientSecrets = ['console_client_secret', 'demo_client_secret'].flatMap((name) => [
    '--volume',
    `${path.join(root, '.secrets', name)}:/run/secrets/${name}:ro`,
  ]);
  const mount = ['--volume', `${integration}:/app/integration:ro`, ...clientSecrets];
  const walk = await compose([
    ...run,
    ...mount,
    'admin-api',
    'integration/journey.ts',
    link,
    password,
  ]);
  check('the journeys of the first administrator and of a user', walk.code === 0);

  const again = await vrata('admin', 'bootstrap', '--email', 'second@example.test');
  check('SEC-AUTH-11: a second bootstrap is refused', again.code === 1 && again.stdout === '');
  const audit = await vrata('audit', 'verify');
  check('SEC-DATA-05: the audit chain verifies', audit.code === 0, audit.stdout);
  await checkStop(compose);
}

async function productionStart(compose) {
  const valid = ['caddy', 'validate', '--config', '/etc/caddy/Caddyfile'];
  const caddyfile = await compose(['run', '--rm', '--no-deps', '--no-TTY', 'caddy', ...valid]);
  check('production: Caddyfile.prod is valid', caddyfile.code === 0);
  const up = await compose(['up', '--detach', '--wait', ...SERVICES]);
  if (check('production: services become ready', up.code === 0)) await checkStop(compose);
}

const DEVELOPMENT = 'vrata-system';
await withProject(DEVELOPMENT, ['compose.yaml', 'compose.apps.yaml'], {}, journey);

if (production && failures === 0) {
  // The images just built, under the names compose.prod.yaml asks for.
  const env = {
    VRATA_REGISTRY: 'localhost',
    VRATA_IMAGE_OWNER: 'vrata',
    VRATA_VERSION: 'system-test',
    VRATA_AUTH_HOST: 'auth.vrata.internal',
    VRATA_CONSOLE_HOST: 'console.vrata.internal',
    VRATA_ACME_EMAIL: 'ops@vrata.internal',
    VRATA_SMTP_HOST: 'smtp.vrata.internal',
    VRATA_MAIL_FROM: 'no-reply@mail.vrata.dev',
  };
  for (const service of ['migrate', ...SERVICES]) {
    await docker([
      'tag',
      `${DEVELOPMENT}-${service}`,
      `localhost/vrata/vrata-${service}:system-test`,
    ]);
  }
  await withProject('vrata-system-prod', ['compose.prod.yaml'], env, productionStart);
}
process.exitCode = failures === 0 ? 0 : 1;
