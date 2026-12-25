// SPDX-License-Identifier: Apache-2.0
// Passwords that are long but follow a pattern (SEC-AUTH-02): NIST SP 800-63B-4 names repetitive
// and sequential characters among the values a blocklist refuses. No file can hold them all.

import { blocklistKey, type PasswordBlocklist } from './blocklist.js';
import { SINGLE_FACTOR_MIN_LENGTH } from './policy.js';

/** Length of the shortest piece whose repetition gives the whole text; its last copy may be cut. */
function period(characters: readonly string[]): number {
	// The failure function of Knuth, Morris and Pratt: linear, unlike trying every length.
	const borders = [0];
	let matched = 0;
	for (let index = 1; index < characters.length; index += 1) {
		while (matched > 0 && characters[index] !== characters[matched]) {
			matched = borders[matched - 1] ?? 0;
		}
		if (characters[index] === characters[matched]) matched += 1;
		borders.push(matched);
	}
	return characters.length - matched;
}

/** From one character to the next: +1, -1 or anything else. After 9 comes 0. */
function step(from: string, to: string): number {
	if (from === '9' && to === '0') return 1;
	if (from === '0' && to === '9') return -1;
	return (to.codePointAt(0) ?? 0) - (from.codePointAt(0) ?? 0);
}

function isSequence(characters: readonly string[]): boolean {
	const steps = new Set(
		characters.slice(1).map((character, index) => step(characters[index] ?? '', character)),
	);
	return steps.size === 1 && (steps.has(1) || steps.has(-1));
}

/**
 * True for a short piece written at least twice (`passwordpassword`) and for a run up or down
 * (`abcdefghijklmnop`, `987654321098765`). Repeating a piece adds nothing that has to be guessed,
 * so only a piece that is long enough to be a password by itself may repeat.
 */
export function followsPattern(key: string): boolean {
	const characters = Array.from(key);
	const piece = period(characters);
	if (piece < SINGLE_FACTOR_MIN_LENGTH && characters.length >= 2 * piece) return true;
	return isSequence(characters);
}

/** The entries of `list`, and every password that follows a pattern. */
export function withPatterns(list: PasswordBlocklist): PasswordBlocklist {
	return Object.freeze({
		size: list.size,
		has: (candidate: string) => list.has(candidate) || followsPattern(blocklistKey(candidate)),
	});
}
