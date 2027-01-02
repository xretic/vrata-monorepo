#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds packages/passwords/data/common-passwords.txt (SEC-AUTH-02) from a list of leaked passwords, most
// common first. Run by hand when the list is updated; the source is in packages/passwords/data/README.md:
//
//   node scripts/build-common-passwords.mjs <downloaded list>

import { readFileSync, writeFileSync } from 'node:fs';

const TARGET = 'packages/passwords/data/common-passwords.txt';
/** `COMMON_PASSWORDS` in packages/passwords/src/common-passwords.ts expects this many. */
const ENTRIES = 100_000;
/** The shortest password any realm can allow, and the shortest one without MFA (`@vrata/domain`). */
const SHORTEST = 8;
const SINGLE_FACTOR = 15;

/** The checksum of payment cards. Such numbers are somebody's data, not a common password. */
function looksLikeCard(entry) {
	if (!/^\d{13,19}$/.test(entry)) return false;
	const digits = Array.from(entry, Number).reverse();
	const sum = digits.reduce((total, digit, index) => {
		const value = index % 2 === 0 ? digit : digit * 2;
		return total + (value > 9 ? value - 9 : value);
	}, 0);
	return sum % 10 === 0;
}

function isUsable(entry) {
	if (/\p{Cc}/u.test(entry)) return false;
	// E-mail addresses and links are not passwords many people share either.
	return !/\S@\S+\.\S|https?:/i.test(entry) && !looksLikeCard(entry);
}

const [source] = process.argv.slice(2);
if (source === undefined) {
	console.error('usage: node scripts/build-common-passwords.mjs <downloaded list>');
	process.exit(2);
}

/** The form @vrata/domain compares in (`blocklistKey`); createBlocklist refuses anything else. */
const keys = new Set(
	readFileSync(source, 'utf8')
		.split(/\r?\n/)
		.map((line) => line.trim().normalize('NFKC').toLowerCase())
		.filter((entry) => Array.from(entry).length >= SHORTEST && isUsable(entry)),
);
// Every long one first: without MFA only those can be chosen, and they are rare in such lists.
const byLength = (long) =>
	[...keys].filter((entry) => Array.from(entry).length >= SINGLE_FACTOR === long);
const chosen = [...byLength(true), ...byLength(false)].slice(0, ENTRIES);
if (chosen.length < ENTRIES) {
	console.error(`only ${String(chosen.length)} usable entries, ${String(ENTRIES)} needed`);
	process.exit(1);
}
writeFileSync(TARGET, `${chosen.sort().join('\n')}\n`);
console.log(`${TARGET}: ${String(chosen.length)} entries`);
