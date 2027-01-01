// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { solveChallenge } from './solve-challenge';

const salt = 'example-salt-of-22-chars';
const rest = { salt, expires: 1_800_000_000, signature: 'example-signature-of-the-idp' };
async function hidden(number: number) {
	const text = new TextEncoder().encode(`${salt}.${String(number)}`);
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', text));
	return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('solveChallenge', () => {
	it.each([0, 999, 1_000, 2_345])('SEC-AUTH-04: finds %i', async (number) => {
		const challenge = await hidden(number);
		await expect(solveChallenge({ ...rest, challenge, maxNumber: 2_345 })).resolves.toEqual({
			...rest,
			number,
		});
	});

	it('gives up at the largest number', async () => {
		const challenge = await hidden(2_346);
		await expect(
			solveChallenge({ ...rest, challenge, maxNumber: 2_345 }),
		).resolves.toBeUndefined();
	});
});
