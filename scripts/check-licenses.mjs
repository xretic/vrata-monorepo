#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Checks the licenses of all installed dependencies (docs/security/supply-chain.md#licenses):
//
//   pnpm license:deps     = pnpm --recursive licenses list --json | node scripts/check-licenses.mjs
//
// The allow-list is the one of the dependency review job in .github/workflows/security.yml. That job
// needs a public repository or GitHub Advanced Security; this check works everywhere.

import { readFileSync } from 'node:fs';
import path from 'node:path';

const workflow = path.join(import.meta.dirname, '..', '.github', 'workflows', 'security.yml');
const list = /allow-licenses: >-\n((?: {12}.+\n)+)/.exec(readFileSync(workflow, 'utf8'))?.[1];
const allowed = new Set((list ?? '').split(',').map((name) => name.trim()));
if (!allowed.has('MIT')) throw new Error('allow-licenses not found in security.yml');

/** Evaluates an SPDX expression: one side of an OR is enough, an AND needs both. */
function accepts(expression) {
  const tokens = expression.match(/[()]|[^\s()]+/g) ?? [];
  const license = () => {
    const token = tokens.shift();
    if (token !== '(') return allowed.has(token);
    const inner = either();
    return tokens.shift() === ')' && inner;
  };
  const both = () => {
    let result = license();
    while (tokens[0] === 'AND') {
      tokens.shift();
      result = license() && result;
    }
    return result;
  };
  const either = () => {
    let result = both();
    while (tokens[0] === 'OR') {
      tokens.shift();
      result = both() || result;
    }
    return result;
  };
  // Leftovers (`WITH`, free text) are not an expression this check understands: refused.
  const result = either();
  return result && tokens.length === 0;
}

const input = JSON.parse(readFileSync(0, 'utf8'));
const licenses = Object.entries(input);
const total = licenses.reduce((sum, [, packages]) => sum + packages.length, 0);
if (total === 0) throw new Error('no dependencies in the input');
const refused = licenses.filter(([license]) => !accepts(license));
for (const [license, packages] of refused) {
  console.error(`${license}: ${packages.map((entry) => entry.name).join(', ')}`);
}
if (refused.length > 0) {
  console.error('Not on the allow-list, see docs/security/supply-chain.md#licenses.');
  process.exit(1);
}
console.log(`Licenses: ${total} packages, all on the allow-list.`);
