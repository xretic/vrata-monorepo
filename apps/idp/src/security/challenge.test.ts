// SPDX-License-Identifier: Apache-2.0
import { randomToken, sha256, type WorkChallenge } from '@vrata/crypto';
import { describe, expect, it } from 'vitest';
import { memoryCounter } from './attempt-limits.js';
import { createChallenges } from './challenge.js';

const keys = [randomToken()];
const ada = { action: 'sign_in', realmId: 'r1', subject: 'ada@example.test' };

export function solve({ salt, challenge, maxNumber, expires, signature }: WorkChallenge) {
	for (let number = 0; number <= maxNumber; number += 1) {
		const hash = Buffer.from(sha256(`${salt}.${String(number)}`)).toString('hex');
		if (hash === challenge) return { salt, number, expires, signature };
	}
	throw new Error('no answer');
}

describe('SEC-AUTH-04: challenges', () => {
	it('accepts a proof once', async () => {
		const challenges = createChallenges(keys);
		const proof = solve(challenges.create(ada));
		expect(await challenges.accept(ada, undefined)).toBe(false);
		expect(await challenges.accept(ada, { ...proof, number: proof.number + 1 })).toBe(false);
		expect(await challenges.accept(ada, proof)).toBe(true);
		expect(await challenges.accept(ada, proof)).toBe(false);
	});

	it('accepts one of several parallel uses', async () => {
		const challenges = createChallenges(keys);
		const proof = solve(challenges.create(ada));
		const uses = await Promise.all(
			Array.from({ length: 10 }, () => challenges.accept(ada, proof)),
		);
		expect(uses.filter(Boolean)).toHaveLength(1);
	});

	it('is for one action, realm and e-mail, however that is typed', async () => {
		const challenges = createChallenges(keys);
		const proof = solve(challenges.create(ada));
		for (const other of [
			{ action: 'register' },
			{ realmId: 'r2' },
			{ subject: 'eve@example.test' },
		]) {
			expect(await challenges.accept({ ...ada, ...other }, proof)).toBe(false);
		}
		expect(await challenges.accept({ ...ada, subject: ' ADA@example.test' }, proof)).toBe(true);
	});

	it('expires after five minutes, before the proof is forgotten', async () => {
		let now = 1_800_000_000_000;
		const seen: { duration?: number }[] = [];
		const challenges = createChallenges(
			keys,
			(options) => {
				seen.push(options);
				return memoryCounter(options);
			},
			() => now,
		);
		const proof = solve(challenges.create(ada));
		now += 300_000;
		expect(await challenges.accept(ada, proof)).toBe(false);
		expect(seen[0]?.duration).toBeGreaterThan(300);
	});

	it('works across instances and key rotation', async () => {
		const proof = solve(createChallenges(keys).create(ada));
		expect(await createChallenges([randomToken(), ...keys]).accept(ada, proof)).toBe(true);
	});

	it('does not take a broken store for a used proof', async () => {
		const challenges = createChallenges(keys, (options) => {
			const counter = memoryCounter(options);
			counter.consume = () => Promise.reject(new Error('store is broken'));
			return counter;
		});
		await expect(challenges.accept(ada, solve(challenges.create(ada)))).rejects.toThrow(
			'store is broken',
		);
	});
});
