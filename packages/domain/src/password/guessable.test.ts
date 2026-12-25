// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createBlocklist } from './blocklist.js';
import { followsPattern, withPatterns } from './guessable.js';
import { checkNewPassword } from './policy.js';

describe('followsPattern', () => {
	it.each([
		'passwordpassword',
		'abcabcabcabcabcabc',
		// The last copy may be cut short.
		'qwerty1qwerty1qwe',
		'aaaaaaaaaaaaaaa',
		'aabaaabaaabaaab',
		'🔑🔒🔑🔒🔑🔒🔑🔒',
	])('SEC-AUTH-02: finds the short piece repeated in %s', (key) => {
		expect(followsPattern(key)).toBe(true);
	});

	it.each([
		'abcdefghijklmnop',
		'ponmlkjihgfedcba',
		'123456789012345',
		'987654321098765',
		'01234567890123456',
	])('SEC-AUTH-02: finds the run in %s', (key) => {
		expect(followsPattern(key)).toBe(true);
	});

	it.each([
		'correct horse battery',
		// A word at both ends, not a repetition.
		'password and password',
		'abcdefghijklmnoq',
		'acegikmoqsuwyace',
		// Even steps, but not from one character to the next.
		'acegikmoqsuwy',
		'1234567890 12345',
		'9081726354453627',
	])('leaves %s alone', (key) => {
		expect(followsPattern(key)).toBe(false);
	});

	it('accepts a repeated piece that is long enough by itself', () => {
		const short = 'seven pears go';
		expect(short).toHaveLength(14);
		expect(followsPattern(short + short)).toBe(true);
		expect(followsPattern(`${short}!${short}!`)).toBe(false);
	});

	it('needs two whole copies', () => {
		expect(followsPattern('abcxyzabcxy')).toBe(false);
		expect(followsPattern('abcxyzabcxyz')).toBe(true);
	});

	it('agrees with trying every length', () => {
		const repeats = (key: string) =>
			Array.from({ length: Math.min(14, Math.floor(key.length / 2)) }, (_, index) =>
				key.startsWith(key.slice(index + 1)),
			).some(Boolean);
		fc.assert(
			fc.property(
				// Two letters repeat often by chance; they are too far apart for a run.
				fc.string({ unit: fc.constantFrom('a', 'c'), minLength: 2, maxLength: 40 }),
				(key) => {
					expect(followsPattern(key)).toBe(repeats(key));
				},
			),
			{ numRuns: 1_000 },
		);
	});

	it('finds every short piece written twice or more', () => {
		fc.assert(
			fc.property(
				fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 14 }),
				fc.integer({ min: 2, max: 8 }),
				(piece, times) => {
					expect(followsPattern(piece.repeat(times))).toBe(true);
				},
			),
		);
	});
});

describe('withPatterns', () => {
	const list = withPatterns(createBlocklist(['correcthorsebatterystaple']));

	it('SEC-AUTH-02: refuses patterns in any case and compatibility form', () => {
		const policy = { minLength: 15, maxLength: 128 };
		for (const raw of ['PasswordPASSWORD', 'ｐａｓｓｗｏｒｄpassword', 'ABCDefghijklmnop']) {
			expect(checkNewPassword(raw, policy, list)).toEqual({
				ok: false,
				reason: 'blocklisted',
			});
		}
		expect(checkNewPassword('seven pears sing', policy, list).ok).toBe(true);
	});

	it('keeps the entries of the list and its size, and is frozen', () => {
		expect(list.has('CorrectHorseBatteryStaple')).toBe(true);
		expect(list.size).toBe(1);
		expect(Object.isFrozen(list)).toBe(true);
	});
});
