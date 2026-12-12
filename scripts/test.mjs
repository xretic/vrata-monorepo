#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// `pnpm test [args]`: runs every package's tests through turbo, passing the arguments on.
//
// A test-name filter (`pnpm test -t SEC-`) runs only part of each suite, so the coverage
// thresholds of a package with few or no matching tests would fail, and turbo would stop
// before the remaining packages. Such runs therefore turn coverage off. Full runs (`pnpm
// test`, `pnpm verify`, CI) keep measuring and enforcing coverage exactly as before.
//
// Integration tests start PostgreSQL and Valkey in Docker (@vrata/testing). Without Docker they
// are skipped: allowed on a laptop, with a warning, and an error in CI, so a green CI run
// always includes them.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const docker =
  spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
    stdio: 'ignore',
    timeout: 10_000,
  }).status === 0;
if (!docker && process.env.CI) {
  console.error('test: no Docker engine in CI, so the integration tests cannot run.');
  process.exit(1);
}

const args = process.argv.slice(2);
const filtered = args.some(
  (arg) => arg === '-t' || arg.startsWith('-t=') || arg.startsWith('--testNamePattern'),
);
// Vitest reads this flag; `node --test` (packages/eslint-config) treats it as a file pattern
// that matches nothing, as it already does with `-t`, and runs its whole small suite.
const extra = filtered ? ['--coverage.enabled=false'] : [];

const turbo = fileURLToPath(new URL('turbo.mjs', import.meta.url));
const result = spawnSync(process.execPath, [turbo, 'run', 'test', '--', ...args, ...extra], {
  stdio: 'inherit',
  // Part of turbo's cache key (turbo.json): a run that skipped tests is never reused once
  // Docker is there.
  env: { ...process.env, VRATA_TEST_DOCKER: docker ? '1' : '0' },
});

if (!docker) {
  console.warn(
    '\ntest: WARNING: no Docker engine, so the PostgreSQL and Valkey integration tests were SKIPPED. CI runs them.',
  );
}
if (result.error) {
  console.error(`test: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
