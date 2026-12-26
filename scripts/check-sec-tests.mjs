#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Every rule of docs/security/requirements.md that holds from Phase 0 or 1 has an automated test
// whose name carries its ID (B1.22), or a line below that says why not. Also refuses test names
// with an ID that does not exist.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Remove a line when its rule gets a test. */
const WITHOUT_TEST = {
	'SEC-AUTH-04': 'not built yet: rate limits (B1.12)',
	'SEC-API-01': 'not built yet: headless sign-in (B1.29)',
	'SEC-API-02': 'not built yet: headless client flag (B1.28)',
	'SEC-API-03': 'not built yet: headless sign-in (B1.29)',
	'SEC-API-04': 'not built yet: headless second step (B1.30)',
	'SEC-API-05': 'not built yet: headless sign-in (B1.29)',
	'SEC-API-06': 'not built yet: links to the pages of a site (B1.31)',
	'SEC-API-07': 'not built yet: headless sign-in (B1.29)',
	'SEC-WEB-01': 'frontend: login and console pages (F1)',
	'SEC-WEB-04': 'frontend: login and console pages (F1)',
	'SEC-WEB-05': 'frontend: login app (F1)',
	'SEC-WEB-06': 'frontend: account and console pages (F1)',
	'SEC-SUP-01': 'enforced by pnpm-workspace.yaml and --frozen-lockfile on every install',
	'SEC-SUP-02': 'enforced by zizmor in security.yml',
	'SEC-SUP-03': 'is security.yml itself',
	'SEC-SUP-04': 'is release.yml itself',
	'SEC-SUP-05': 'repository setting (branch protection) and CODEOWNERS',
	'SEC-SUP-06': 'a rule for reviewers',
};

/** Has a test for what exists, but production does not meet the whole rule yet. */
const INCOMPLETE = {
	'SEC-SESS-04': 'the console is done, the account portal is not built yet (F2.6)',
	'SEC-SESS-05': 'session limits are not configurable per realm',
};

const requirements = readFileSync('docs/security/requirements.md', 'utf8');
const rules = new Map(
	[...requirements.matchAll(/^\| (SEC-[A-Z]+-\d{2}) \[P(\d)\] \|/gm)].map(([, id, phase]) => [
		id,
		Number(phase),
	]),
);

// Unit, integration and system tests; ee/ has its own rules.
const files = execFileSync(
	'git',
	['ls-files', '--cached', '--others', '--exclude-standard', '*.test.*', 'scripts/*-test.mjs'],
	{ encoding: 'utf8' },
)
	.split('\n')
	.filter((file) => file !== '');

const tested = new Set();
const problems = [];
for (const file of files) {
	for (const line of readFileSync(file, 'utf8').split('\n')) {
		if (/\b(it|test|describe)\.(skip|only|todo|fails)\b/.test(line)) {
			problems.push(`${file}: a test that is skipped or excludes others proves nothing`);
		}
		// Only names count, which are strings; a comment tests nothing.
		if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
		// `SEC-WEB-02/03` names two rules.
		for (const [, area, numbers] of line.matchAll(
			/['"`].*?SEC-([A-Z]+)-(\d{2}(?:\/\d{2})*)/g,
		)) {
			for (const number of numbers.split('/')) {
				const id = `SEC-${area}-${number}`;
				if (rules.has(id)) tested.add(id);
				else problems.push(`${file}: ${id} is not in docs/security/requirements.md`);
			}
		}
	}
}

let checked = 0;
for (const [id, phase] of rules) {
	if (phase > 1) continue;
	checked += 1;
	if (!tested.has(id) && !Object.hasOwn(WITHOUT_TEST, id)) {
		problems.push(`${id} has no test with its ID in the name`);
	}
}
if (rules.size === 0) problems.push('no rule found in docs/security/requirements.md');

if (problems.length > 0) {
	console.error(`sec:check:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
	process.exit(1);
}
const open = Object.keys(WITHOUT_TEST).filter((id) => !tested.has(id));
console.log(`sec:check: ${String(checked - open.length)} of ${String(checked)} rules have a test.`);
for (const id of open) console.log(`  ${id}: ${WITHOUT_TEST[id]}`);
console.log('Tested, but not complete:');
for (const [id, gap] of Object.entries(INCOMPLETE)) console.log(`  ${id}: ${gap}`);
