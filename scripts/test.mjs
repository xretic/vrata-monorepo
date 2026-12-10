#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// `pnpm test [args]`: runs every package's tests through turbo, passing the arguments on.
//
// A test-name filter (`pnpm test -t SEC-`) runs only part of each suite, so the coverage
// thresholds of a package with few or no matching tests would fail, and turbo would stop
// before the remaining packages. Such runs therefore turn coverage off. Full runs (`pnpm
// test`, `pnpm verify`, CI) keep measuring and enforcing coverage exactly as before.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
});

if (result.error) {
  console.error(`test: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
