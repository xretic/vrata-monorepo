#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
//
// Checks the licensing rules of ADR-0012 (docs/legal/licensing.md):
//
// 1. Every hand-written source file declares its license with an SPDX header in its first
//    three lines (a shebang may come first):
//      - files under any `ee/` directory:  SPDX-License-Identifier: LicenseRef-Vrata-Enterprise
//      - every other source file:           SPDX-License-Identifier: Apache-2.0
// 2. Enterprise source code may exist only once NOTICE names the legal entity that grants
//    subscriptions ("Enterprise Licensor: <name>").
//
// Files come from Git (tracked + untracked but not ignored), so build output and anything in
// .gitignore are never checked. Outside a Git checkout it falls back to walking the tree.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const sourceFile = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
// Used only by the fallback walk; Git already skips everything in .gitignore.
const skipDirs = new Set([
  'node_modules',
  '.git',
  'dist',
  '.next',
  'out',
  'coverage',
  '.turbo',
  '.idea',
  '.vscode',
  'storybook-static',
  'playwright-report',
  'test-results',
  'reports',
]);
// Generated files we never edit by hand.
const exemptFiles = new Set(['next-env.d.ts']);
const exemptPathPrefixes = ['packages/db/migrations/'];

const APACHE = 'Apache-2.0';
const ENTERPRISE = 'LicenseRef-Vrata-Enterprise';
const headerPattern = /SPDX-License-Identifier:\s*(\S+)/;
const licensorPattern = /^Enterprise Licensor:\s*(.+?)\s*$/m;
const licensorPlaceholder = /not yet designated/i;

/** @returns {string[] | undefined} repository-relative paths, or undefined outside Git */
function filesFromGit() {
  try {
    const out = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    // --cached also lists files deleted in the working tree; skip those.
    return out.split('\0').filter((file) => file.length > 0 && existsSync(path.join(root, file)));
  } catch {
    return undefined;
  }
}

/** @param {string} dir absolute path */
function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) yield* walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      yield path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/');
    }
  }
}

const allFiles = filesFromGit() ?? [...walk(root)];
const problems = [];
let checked = 0;
let enterpriseFiles = 0;

for (const rel of allFiles) {
  if (!sourceFile.test(rel)) continue;
  if (exemptFiles.has(path.posix.basename(rel))) continue;
  if (exemptPathPrefixes.some((prefix) => rel.startsWith(prefix))) continue;

  const isEnterprise = rel.split('/').includes('ee');
  const expected = isEnterprise ? ENTERPRISE : APACHE;
  const head = readFileSync(path.join(root, rel), 'utf8').split(/\r?\n/, 3).join('\n');
  const match = headerPattern.exec(head);
  checked += 1;
  if (isEnterprise) enterpriseFiles += 1;

  if (!match) {
    problems.push(`${rel}: missing "// SPDX-License-Identifier: ${expected}" in the first lines`);
  } else if (match[1] !== expected) {
    problems.push(`${rel}: has "${match[1]}", expected "${expected}"`);
  }
}

if (enterpriseFiles > 0) {
  const notice = existsSync(path.join(root, 'NOTICE'))
    ? readFileSync(path.join(root, 'NOTICE'), 'utf8')
    : '';
  const licensor = licensorPattern.exec(notice)?.[1];
  if (licensor === undefined || licensorPlaceholder.test(licensor)) {
    problems.push(
      `ee/ contains ${enterpriseFiles} source file(s), but NOTICE does not name the ` +
        '"Enterprise Licensor" legal entity (docs/legal/licensing.md#before-the-first-sale-checklist)',
    );
  }
}

if (problems.length > 0) {
  console.error(`license:check: ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('See docs/legal/licensing.md#how-a-files-license-is-determined');
  process.exit(1);
}

console.log(`license:check: ${checked} source file(s) have correct SPDX headers.`);
