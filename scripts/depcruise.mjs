#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs dependency-cruiser over apps/, packages/ and ee/ source code.
// Skips gracefully while the repository has no source files yet (Phase 0 start).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const roots = ['apps', 'packages', 'ee'];
const sourceFile = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;

function hasSource(dir) {
  if (!existsSync(dir)) return false;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.next') continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (hasSource(full)) return true;
    } else if (sourceFile.test(entry)) {
      return true;
    }
  }
  return false;
}

const targets = roots.filter((r) => hasSource(r));
if (targets.length === 0) {
  console.log('depcruise: no source files yet, nothing to check.');
  process.exit(0);
}

// Resolve the CLI through the package's own "bin" field instead of hard-coding a file name.
// (dependency-cruiser does not export package.json, so read it from the root node_modules,
// where pnpm links every root devDependency.)
const pkgJsonPath = path.resolve('node_modules', 'dependency-cruiser', 'package.json');
const { bin } = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
const cli = path.join(path.dirname(pkgJsonPath), typeof bin === 'string' ? bin : bin.depcruise);

const result = spawnSync(
  process.execPath,
  [cli, '--config', '.dependency-cruiser.cjs', '--output-type', 'err-long', ...targets],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
