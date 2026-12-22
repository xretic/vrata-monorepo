#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The backend as it is deployed (`pnpm test:system`, and in CI): builds the service images, starts
// them with PostgreSQL, Valkey and Caddy from compose.yaml + compose.apps.yaml, and lets the first
// administrator go from `vrata admin bootstrap` to admin-api (apps/admin-api/integration/journey.ts).
//
// A Compose project of its own with new volumes: the development database is not touched. Needs
// Docker and `pnpm dev:setup` (TLS certificates), and `docker compose down` first if the
// development stack is running (ports and network).

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const FILES = ['-p', 'vrata-system', '-f', 'compose.yaml', '-f', 'compose.apps.yaml'];
const SERVICES = ['idp', 'admin-api', 'worker'];

for (const file of ['compose.apps.yaml', 'infra/certs/rootCA.pem', '.secrets/valkey.acl']) {
  if (existsSync(path.join(root, file))) continue;
  console.error(`${file} not found. Run this from the repository root, after \`pnpm dev:setup\`.`);
  process.exit(1);
}

/** Runs `docker compose …`; stdout is shown, or returned when `capture` is set. */
function compose(args, capture = false) {
  return new Promise((resolve) => {
    const child = spawn('docker', ['compose', ...FILES, ...args], {
      stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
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

/** A command in a new container of the admin-api image, with that service's configuration. */
const adminTool = (args, options = []) =>
  compose(['run', '--rm', '--no-deps', '--no-TTY', ...options, 'admin-api', ...args], true);
const vrata = (...args) => adminTool(['dist/cli/main.js', ...args]);

async function main() {
  const up = await compose(['up', '--build', '--detach', '--wait', 'caddy', ...SERVICES]);
  if (!check('images build, services become ready', up.code === 0)) return;

  const bootstrap = await vrata('admin', 'bootstrap', '--email', 'root@example.test');
  const link = bootstrap.stdout.trim().split('\n').at(-1) ?? '';
  if (!check('vrata admin bootstrap prints a link', bootstrap.code === 0)) return;

  const integration = path.join(root, 'apps', 'admin-api', 'integration');
  const journey = await compose([
    ...['run', '--rm', '--no-deps', '--no-TTY'],
    ...['--volume', `${integration}:/app/integration:ro`],
    ...['admin-api', 'integration/journey.ts', link],
  ]);
  check('the journey of the first administrator', journey.code === 0);

  const again = await vrata('admin', 'bootstrap', '--email', 'second@example.test');
  check('SEC-AUTH-11: a second bootstrap is refused', again.code === 1 && again.stdout === '');
  const audit = await vrata('audit', 'verify');
  check('SEC-DATA-05: the audit chain verifies', audit.code === 0, audit.stdout);

  const started = Date.now();
  await compose(['stop', ...SERVICES]);
  check('services stop in time', Date.now() - started < 10_000);
  const states = await compose(['ps', '--all', '--format', '{{.Service}} {{.ExitCode}}'], true);
  for (const service of SERVICES) {
    const state = states.stdout.split('\n').find((line) => line.startsWith(`${service} `));
    check(`${service} exits cleanly`, state === `${service} 0`, state ?? 'no container');
  }
}

// Only this project's own containers and volumes.
const clean = () => compose(['down', '--volumes', '--remove-orphans']);
await clean();
await main();
if (failures > 0) await compose(['logs', '--no-color', '--tail', '60']);
await clean();
process.exitCode = failures === 0 ? 0 : 1;
