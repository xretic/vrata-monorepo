#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// PostToolUse hook for Edit/Write: formats the edited file with the repository's Prettier.
// Never blocks: formatting problems are reported by `pnpm lint` anyway.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let input;
try {
  input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
} catch {
  process.exit(0);
}

const filePath = input?.tool_input?.file_path;
if (typeof filePath !== 'string') process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const abs = path.resolve(projectDir, filePath);
const formattable = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx|json|md|mdx|css|yaml|yml)$/i;
if (!formattable.test(abs) || !existsSync(abs)) process.exit(0);

let prettierBin;
try {
  const require = createRequire(path.join(projectDir, 'package.json'));
  prettierBin = path.join(
    path.dirname(require.resolve('prettier/package.json')),
    'bin',
    'prettier.cjs',
  );
} catch {
  process.exit(0); // dependencies not installed yet
}

spawnSync(process.execPath, [prettierBin, '--write', '--log-level', 'warn', abs], {
  cwd: projectDir,
  stdio: ['ignore', 'ignore', 'inherit'],
  timeout: 20_000,
});
process.exit(0);
