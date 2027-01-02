// SPDX-License-Identifier: Apache-2.0
import { realmSettings } from '@vrata/contracts/realm-settings';
import { verifyPassword } from '@vrata/crypto';
import { createBlocklist } from '@vrata/domain';
import { describe, expect, it } from 'vitest';
import { createPasswordSetter } from './new-password.js';
import { createWorkLimiter } from './work-limiter.js';

const blocklist = createBlocklist(['common-password-1']);
const set = createPasswordSetter({
	blocklist,
	work: createWorkLimiter({ concurrency: 1, queue: 0 }),
});
const settings = realmSettings.parse({});
const GOOD = 'four words for a test';

describe('createPasswordSetter', () => {
	it('hashes a password that follows the rules', async () => {
		const result = await set(GOOD, settings);
		expect(result.ok && (await verifyPassword(result.hash, GOOD))).toBe(true);
	});

	it('SEC-AUTH-02: refuses a short and a common one, as registration does', async () => {
		const weak = { ok: false, reason: 'weak' };
		expect(await set('fourteen chars', settings)).toEqual(weak);
		expect(await set('Common-Password-1', settings)).toEqual(weak);
		const broken = { ...settings, password: { minLength: 3 } };
		expect(await set(GOOD, broken)).toEqual(weak);
	});

	it('SEC-AUTH-05: turns requests away instead of using up the memory', async () => {
		const [first, second] = await Promise.all([set(GOOD, settings), set(GOOD, settings)]);
		expect(first.ok).toBe(true);
		expect(second).toEqual({ ok: false, reason: 'busy' });
	});
});
