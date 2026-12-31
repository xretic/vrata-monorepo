// SPDX-License-Identifier: Apache-2.0
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { MAIL_LIMIT, valkeyMailLimiter } from './limit.js';

/** Sets in memory with the four commands the limiter uses; the integration test uses Valkey. */
function fakeValkey(error: Error | null = null) {
	const sets = new Map<string, Set<string>>();
	const expiries: unknown[][] = [];
	const set = (key: string) => {
		const found = sets.get(key) ?? new Set<string>();
		sets.set(key, found);
		return found;
	};
	const valkey = {
		multi() {
			const replies: [Error | null, unknown][] = [];
			const chain = {
				sadd: (key: string, member: string) => {
					set(key).add(member);
					replies.push([error, 1]);
					return chain;
				},
				scard: (key: string) => {
					replies.push([null, set(key).size]);
					return chain;
				},
				expire: (...args: unknown[]) => {
					expiries.push(args);
					replies.push([null, 1]);
					return chain;
				},
				exec: () => Promise.resolve(replies),
			};
			return chain;
		},
		srem: (key: string, member: string) => Promise.resolve(Number(set(key).delete(member))),
	} as unknown as Pick<Redis, 'multi' | 'srem'>;
	return { valkey, sets, expiries };
}

describe('valkeyMailLimiter', () => {
	it('allows five different events per user and kind, then no more', async () => {
		const { valkey, sets, expiries } = fakeValkey();
		const limiter = valkeyMailLimiter(valkey);
		const answers: boolean[] = [];
		for (let event = 0; event < MAIL_LIMIT + 3; event += 1) {
			answers.push(await limiter.allow('reset_password', 'user', String(event)));
		}
		expect(answers).toEqual([true, true, true, true, true, false, false, false]);
		expect(await limiter.allow('verify_email', 'user', '0')).toBe(true);
		expect(await limiter.allow('reset_password', 'other', '0')).toBe(true);
		// Under the only key prefix the Valkey ACL allows, and never without an end.
		expect([...sets.keys()].every((key) => key.startsWith('vrata:mail:'))).toBe(true);
		expect(sets.get('vrata:mail:reset_password:user')?.size).toBe(MAIL_LIMIT);
		expect(expiries[0]).toEqual(['vrata:mail:reset_password:user', 3_600, 'NX']);
	});

	it('takes another number and time', async () => {
		const { valkey, expiries } = fakeValkey();
		const limiter = valkeyMailLimiter(valkey);
		const limit = { count: 1, seconds: 60 };
		expect(await limiter.allow('realm', 'acme', 'a', limit)).toBe(true);
		expect(await limiter.allow('realm', 'acme', 'b', limit)).toBe(false);
		expect(expiries[0]).toEqual(['vrata:mail:realm:acme', 60, 'NX']);
	});

	it('counts a retried event once', async () => {
		const limiter = valkeyMailLimiter(fakeValkey().valkey);
		for (let attempt = 0; attempt < MAIL_LIMIT * 2; attempt += 1) {
			expect(await limiter.allow('verify_email', 'user', 'same')).toBe(true);
		}
	});

	it('fails instead of letting everything through when Valkey refuses', async () => {
		const limiter = valkeyMailLimiter(fakeValkey(new Error('NOPERM')).valkey);
		await expect(limiter.allow('verify_email', 'user', '1')).rejects.toThrow('NOPERM');
	});
});
