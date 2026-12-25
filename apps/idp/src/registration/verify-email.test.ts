// SPDX-License-Identifier: Apache-2.0
import { hashPassword } from '@vrata/crypto';
import { describe, expect, it } from 'vitest';
import { createEmailVerification } from './verify-email.js';

const request = { ip: '203.0.113.7' };

/** What the callback decided about `stored`, for a password typed on the page. */
async function decide(stored: string | undefined, password: string): Promise<boolean> {
	let decision = false;
	const verification = await createEmailVerification({
		verify: async (_realmId, _token, checkPassword, from) => {
			expect(from).toBe(request);
			decision = await checkPassword(stored);
			return { ok: false, reason: 'invalid_token' };
		},
	});
	await verification.verify({ realmId: 'r1', token: 't', password, request });
	return decision;
}

describe('createEmailVerification', () => {
	it('SEC-AUTH-12: accepts the password of the account in any compatibility form', async () => {
		const stored = await hashPassword('seven pears sing');
		expect(await decide(stored, 'seven pears sing')).toBe(true);
		expect(await decide(stored, 'ｓｅｖｅｎ pears sing')).toBe(true);
	});

	it('SEC-AUTH-12: refuses another password, and an account without one', async () => {
		expect(await decide(await hashPassword('seven pears sing'), 'eight pears sing')).toBe(
			false,
		);
		expect(await decide(undefined, 'seven pears sing')).toBe(false);
	});

	it('SEC-AUTH-05: refuses more than 128 characters before hashing', async () => {
		// Not a hash: verifying it would throw.
		expect(await decide('not-a-hash', 'x'.repeat(129))).toBe(false);
	});
});
