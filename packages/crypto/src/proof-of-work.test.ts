// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PROOF_OF_WORK } from './params.js';
import { createWorkChallenge, verifyWorkProof, type WorkChallenge } from './proof-of-work.js';
import { randomToken } from './random.js';

const NOW = 1_800_000_000;
const keys = [randomToken(), randomToken()];
const [newest = '', older = ''] = keys;

/** What a browser does. */
function solve({ salt, challenge, maxNumber, expires, signature }: WorkChallenge) {
	for (let number = 0; number <= maxNumber; number += 1) {
		const hash = createHash('sha256')
			.update(`${salt}.${String(number)}`)
			.digest('hex');
		if (hash === challenge) return { salt, number, expires, signature };
	}
	throw new Error('no answer');
}

describe('SEC-AUTH-04: proof of work', () => {
	const challenge = createWorkChallenge(keys, 'sign_in', NOW);
	const proof = solve(challenge);

	it('is accepted once the number is found, until it expires', () => {
		expect(challenge.expires).toBe(NOW + 300);
		expect(challenge.maxNumber).toBe(PROOF_OF_WORK.maxNumber);
		expect(verifyWorkProof(keys, 'sign_in', proof, NOW)).toBe(true);
		expect(verifyWorkProof(keys, 'sign_in', proof, NOW + 299)).toBe(true);
		expect(verifyWorkProof(keys, 'sign_in', proof, NOW + 300)).toBe(false);
	});

	it('is good for its own context only', () => {
		expect(verifyWorkProof(keys, 'register', proof, NOW)).toBe(false);
		expect(verifyWorkProof(keys, '', proof, NOW)).toBe(false);
	});

	it('does not say the number', () => {
		expect(Object.keys(challenge).sort()).toEqual([
			'challenge',
			'expires',
			'maxNumber',
			'salt',
			'signature',
		]);
	});

	it('is different every time', () => {
		const other = createWorkChallenge(keys, 'sign_in', NOW);
		expect(other.salt).not.toBe(challenge.salt);
		expect(other.challenge).not.toBe(challenge.challenge);
	});

	it('refuses any other number, date, salt and signature', () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: PROOF_OF_WORK.maxNumber }), (number) => {
				expect(verifyWorkProof(keys, 'sign_in', { ...proof, number }, NOW)).toBe(
					number === proof.number,
				);
			}),
		);
		for (const change of [
			{ expires: proof.expires + 1 },
			{ salt: randomToken(16) },
			{ signature: randomToken() },
			{ signature: '' },
		]) {
			expect(verifyWorkProof(keys, 'sign_in', { ...proof, ...change }, NOW)).toBe(false);
		}
	});

	it('CVE-2025-68113: digits cannot be moved between the salt and the number', () => {
		const digits = String(proof.number);
		for (let at = 1; at < digits.length; at += 1) {
			const moved = {
				...proof,
				salt: `${proof.salt}.${digits.slice(0, at)}`,
				number: Number(digits.slice(at)),
			};
			expect(verifyWorkProof(keys, 'sign_in', moved, NOW)).toBe(false);
		}
	});

	it('signs with the newest key and accepts the older ones', () => {
		expect(verifyWorkProof([newest], 'sign_in', proof, NOW)).toBe(true);
		expect(verifyWorkProof([older], 'sign_in', proof, NOW)).toBe(false);
		expect(verifyWorkProof([randomToken(), newest], 'sign_in', proof, NOW)).toBe(true);
	});

	it('refuses to work without keys or with a short one', () => {
		for (const bad of [[], [''], ['x'.repeat(31)], [newest, 'short']]) {
			expect(() => createWorkChallenge(bad, 'sign_in', NOW)).toThrow(TypeError);
			expect(() => verifyWorkProof(bad, 'sign_in', proof, NOW)).toThrow(TypeError);
		}
		expect(createWorkChallenge(['x'.repeat(32)], 'sign_in', NOW).salt).toHaveLength(22);
	});
});
