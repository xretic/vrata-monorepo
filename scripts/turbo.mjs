#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs the workspace's Turborepo with its anonymous telemetry disabled. Every root script that
// calls turbo goes through this wrapper, so telemetry stays off on every machine and in CI
// without relying on per-machine settings. `pnpm dev:setup` also runs
// `turbo telemetry disable` once for direct `pnpm exec turbo` calls.
// https://turborepo.dev/docs/telemetry

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Resolve the CLI through the package's own "bin" field instead of hard-coding a file name.
const require = createRequire(import.meta.url);
const pkgJsonPath = require.resolve('turbo/package.json');
const { bin } = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
const cli = path.join(path.dirname(pkgJsonPath), typeof bin === 'string' ? bin : bin.turbo);

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1' },
});

if (result.error) {
  console.error(`turbo: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
