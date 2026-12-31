// SPDX-License-Identifier: Apache-2.0
import type { Logger } from '@vrata/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Secret } from '@vrata/config';
import { randomToken } from '@vrata/crypto';
import {
	CHALLENGE_AFTER,
	createAttemptLimits,
	FREE_FAILURES,
	memoryCounter,
	type Attempt,
	type AttemptLimits,
	type ProofNeeded,
	type Refusal,
	type SignInAttempt,
} from './attempt-limits.js';
import { clientKey } from './client-address.js';
import { connectCounters } from './valkey.js';

const ada = { realmId: 'r1', subject: 'ada@example.test', address: '203.0.113.7' };
/** A different network each time. */
const somewhere = (index: number) => `198.51.${String(index >> 8)}.${String(index & 255)}`;

let limits: AttemptLimits;
/** Every try shows a proof of work unless the test says otherwise. */
function withProof(inner: AttemptLimits): AttemptLimits {
	const yes = () => Promise.resolve(true);
	return {
		signIn: (attempt, proven = yes) => inner.signIn(attempt, proven),
		allow: (action, attempt, proven = yes) => inner.allow(action, attempt, proven),
	};
}
beforeEach(() => {
	vi.useFakeTimers();
	limits = withProof(createAttemptLimits());
});
afterEach(() => {
	vi.useRealTimers();
});

function open(attempt: SignInAttempt | Refusal | ProofNeeded): SignInAttempt {
	if (!attempt.allowed) throw new Error(`refused: ${attempt.reason}`);
	return attempt;
}
async function fail(attempt: Attempt = ada, times = 1) {
	for (let index = 0; index < times; index += 1) {
		await open(await limits.signIn(attempt)).failed();
	}
}

it('SEC-API-05: second factors count against the totals of the visitor and of the site', async () => {
	const step = { ...ada, site: 'shop' };
	const results: boolean[] = [];
	for (let index = 0; index < 61; index += 1)
		results.push((await limits.allow('totp', step)).allowed);
	expect(results.indexOf(false)).toBe(60);
	for (let index = 0; index < 40; index += 1)
		expect((await limits.allow('totp', { ...step, address: somewhere(index) })).allowed).toBe(
			true,
		);
	expect((await limits.allow('totp', { ...step, address: '192.0.2.1' })).allowed).toBe(false);
	expect((await limits.allow('totp', { ...step, site: 'blog' })).allowed).toBe(true);
});

describe('SEC-AUTH-04: when a try needs a proof of work', () => {
	const none = () => Promise.resolve(false);
	/** Whether it would be asked for a proof; a try that is not asked counts nothing here either. */
	const asked = async (attempt: Attempt): Promise<boolean> => {
		const answer = await limits.signIn(attempt, none);
		if (answer.allowed) await answer.cancelled();
		else if (answer.reason !== 'proof') throw new Error('refused');
		return !answer.allowed;
	};
	const failElsewhere = async (times: number, attempt: Attempt = ada) => {
		for (let index = 0; index < times; index += 1)
			await fail({ ...attempt, address: somewhere(index) });
	};

	it('after ten failures of one account from anywhere, alike for every account', async () => {
		for (const subject of ['ada@example.test', 'ghost@example.test']) {
			const from = { ...ada, subject, address: somewhere(200) };
			await failElsewhere(CHALLENGE_AFTER - 1, from);
			expect(await asked(from)).toBe(false);
			await fail({ ...from, address: somewhere(100) });
			expect(await asked(from)).toBe(true);
		}
		expect(await asked({ ...ada, subject: 'eve@example.test' })).toBe(false);
	});

	it('SEC-AUTH-03: also where the account has signed in, or it would tell who has one here', async () => {
		const home = { ...ada, address: '192.0.2.1' };
		const ghost = { ...home, subject: 'ghost@example.test' };
		await open(await limits.signIn(home)).succeeded();
		for (const account of [home, ghost]) {
			// Failures from the shared address count alike as well.
			await fail(account, 2);
			await failElsewhere(CHALLENGE_AFTER - 3, account);
			expect(await asked(account)).toBe(false);
			await fail({ ...account, address: somewhere(100) });
			expect(await asked(account)).toBe(true);
		}
		// With a proof the owner gets in, however many failures there were.
		for (let index = 0; index < 120; index += 1)
			await limits.signIn({ ...ada, address: somewhere(index + 200) });
		await open(await limits.signIn(home)).succeeded();
	});

	it('after ten failures from one address, whatever the account', async () => {
		const guess = (index: number) => ({ ...ada, subject: `u${String(index)}@example.test` });
		for (let index = 0; index < CHALLENGE_AFTER; index += 1) await fail(guess(index));
		expect(await asked(guess(50))).toBe(true);
		expect(await asked({ ...guess(51), address: somewhere(1) })).toBe(false);
	});

	it.each([0, CHALLENGE_AFTER])(
		'tries without a proof do not bring the account closer to its limit, %s failures before',
		async (failures) => {
			await failElsewhere(failures);
			const flood = await Promise.all(
				Array.from({ length: 400 }, (_, index) =>
					limits.signIn({ ...ada, address: somewhere(index + 300) }, none),
				),
			);
			// All of them read a count of 0 at the same time: still only ten get to try a password.
			const tried = flood.filter((answer) => answer.allowed);
			expect(tried).toHaveLength(CHALLENGE_AFTER - failures);
			expect((await limits.signIn({ ...ada, address: somewhere(900) })).allowed).toBe(true);
		},
	);

	it('a refund after the end of the window gives no more guesses in the next one', async () => {
		await fail({ ...ada, address: somewhere(0) });
		const pending = [];
		for (let index = 1; index < 8; index += 1)
			pending.push(open(await limits.signIn({ ...ada, address: somewhere(index) })));
		vi.advanceTimersByTime(3_600_000);
		for (const attempt of pending) await attempt.cancelled();
		await failElsewhere(CHALLENGE_AFTER);
		expect(await asked({ ...ada, address: somewhere(200) })).toBe(true);
	});

	it('checks a proof once at most, and not when the limit is used up', async () => {
		const proven = vi.fn(() => Promise.resolve(true));
		await limits.signIn(ada, proven);
		expect(proven).not.toHaveBeenCalled();
		await failElsewhere(CHALLENGE_AFTER);
		expect((await limits.signIn(ada, proven)).allowed).toBe(true);
		expect(proven).toHaveBeenCalledOnce();
		for (let index = 0; index < 100; index += 1)
			await limits.signIn({ ...ada, address: somewhere(index + 300) });
		expect(await limits.signIn(ada, proven)).toMatchObject({ reason: 'limit' });
		expect(proven).toHaveBeenCalledOnce();
	});

	it('SEC-DATA-05: reports the first request for a proof and the first refusal in an hour', async () => {
		await failElsewhere(CHALLENGE_AFTER);
		const reported = async (index: number, proven = none) => {
			const answer = await limits.signIn({ ...ada, address: somewhere(index) }, proven);
			return !answer.allowed && answer.report;
		};
		expect([await reported(300), await reported(301)]).toEqual([true, false]);
		await failElsewhere(100 - CHALLENGE_AFTER);
		expect([await reported(302), await reported(303)]).toEqual([true, false]);
		vi.advanceTimersByTime(3_600_000);
		await failElsewhere(CHALLENGE_AFTER);
		expect(await reported(304)).toBe(true);
	});

	it.each(['register', 'reset'] as const)('%s: after ten from one address', async (action) => {
		const one = (index: number) => ({ ...ada, subject: `u${String(index)}@example.test` });
		for (let index = 0; index < CHALLENGE_AFTER; index += 1)
			expect((await limits.allow(action, one(index), none)).allowed).toBe(true);
		for (let index = 0; index < 50; index += 1) {
			const answer = await limits.allow(action, one(100 + index), none);
			expect(answer).toMatchObject({ allowed: false, reason: 'proof' });
			vi.advanceTimersByTime(2_000);
		}
		const elsewhere = { ...one(200), address: somewhere(1) };
		expect((await limits.allow(action, elsewhere, none)).allowed).toBe(true);
	});

	it('never for a link from an e-mail, a second factor or a site with its own forms', async () => {
		for (let index = 0; index < 20; index += 1) {
			const one = { ...ada, subject: `token-${String(index)}` };
			expect((await limits.allow('link', one, none)).allowed).toBe(true);
			expect((await limits.allow('totp', one, none)).allowed).toBe(true);
			const shop = { ...one, site: 'shop', address: '192.0.2.9' };
			expect((await limits.allow('register', shop, none)).allowed).toBe(true);
			const attempt = await limits.signIn(shop, none);
			if (!attempt.allowed) throw new Error('refused');
			await attempt.failed();
		}
	});
});

describe('sign-in', () => {
	it('SEC-AUTH-04: pauses after five failures, twice as long each time, 15 minutes at most', async () => {
		for (const seconds of [30, 60, 120, 240, 480, 900, 900]) {
			await fail(ada, FREE_FAILURES);
			expect(await limits.signIn(ada)).toMatchObject({
				allowed: false,
				retryAfterSeconds: seconds,
			});
			vi.advanceTimersByTime((seconds - 1) * 1000);
			expect((await limits.signIn(ada)).allowed).toBe(false);
			vi.advanceTimersByTime(1_001);
		}
	});

	it('SEC-AUTH-04: a burst of parallel guesses gets no further than guesses one by one', async () => {
		const burst = await Promise.all(Array.from({ length: 30 }, () => limits.signIn(ada)));
		const started = burst.filter((attempt) => attempt.allowed);
		expect(started).toHaveLength(FREE_FAILURES);
		await Promise.all(started.map((attempt) => attempt.failed()));
		// One pause, not five of them.
		expect(await limits.signIn(ada)).toMatchObject({ retryAfterSeconds: 30 });
	});

	it('a right password clears the failures and the length of the next pause', async () => {
		await fail(ada, FREE_FAILURES);
		vi.advanceTimersByTime(31_000);
		await open(await limits.signIn(ada)).succeeded();
		await fail(ada, FREE_FAILURES);
		expect(await limits.signIn(ada)).toMatchObject({ retryAfterSeconds: 30 });
	});

	it('SEC-AUTH-04: counts an account together however its e-mail is typed', async () => {
		await fail(ada, 3);
		await fail({ ...ada, subject: ' ADA@Example.test ' }, 2);
		expect((await limits.signIn(ada)).allowed).toBe(false);
	});

	it('SEC-AUTH-04: a stranger does not lock out the user, nor another realm', async () => {
		await fail(ada, FREE_FAILURES);
		expect((await limits.signIn({ ...ada, address: somewhere(1) })).allowed).toBe(true);
		expect((await limits.signIn({ ...ada, realmId: 'r2' })).allowed).toBe(true);
	});

	it('SEC-AUTH-04: limits guesses at one account from many addresses, except where it signed in', async () => {
		const home = { ...ada, address: '192.0.2.1' };
		await open(await limits.signIn(home)).succeeded();
		for (let index = 0; index < 100; index += 1) {
			await fail({ ...ada, address: somewhere(index) });
		}
		expect((await limits.signIn({ ...ada, address: somewhere(200) })).allowed).toBe(false);
		expect((await limits.signIn(home)).allowed).toBe(true);
		vi.advanceTimersByTime(3_600_000);
		expect((await limits.signIn({ ...ada, address: somewhere(200) })).allowed).toBe(true);
	});

	it('SEC-AUTH-04: limits one address that tries many accounts, by minute and by hour', async () => {
		const guess = (index: number) => ({ ...ada, subject: `user${String(index)}@example.test` });
		for (let index = 0; index < 60; index += 1) await fail(guess(index));
		expect(await limits.signIn(guess(60))).toMatchObject({ retryAfterSeconds: 60 });
		vi.advanceTimersByTime(60_000);
		for (let index = 60; index < 100; index += 1) await fail(guess(index));
		vi.advanceTimersByTime(60_000);
		expect((await limits.signIn(guess(100))).allowed).toBe(false);
		expect((await limits.signIn({ ...guess(100), address: somewhere(1) })).allowed).toBe(true);
	});

	it('SEC-API-05: what a site says about an address counts for that site alone', async () => {
		const shop = { ...ada, site: 'shop' };
		await fail(shop, FREE_FAILURES);
		expect((await limits.signIn(shop)).allowed).toBe(false);
		// The same address and account, through another site and on the login page.
		expect((await limits.signIn({ ...ada, site: 'blog' })).allowed).toBe(true);
		expect((await limits.signIn(ada)).allowed).toBe(true);
	});

	it('SEC-API-05: a flood of one address through a site leaves the address free elsewhere', async () => {
		const guess = (index: number, site?: string) => ({
			...ada,
			subject: `user${String(index)}@example.test`,
			...(site === undefined ? {} : { site }),
		});
		for (let index = 0; index < 60; index += 1) await fail(guess(index, 'shop'));
		expect((await limits.signIn(guess(60, 'shop'))).allowed).toBe(false);
		expect((await limits.signIn(guess(60, 'blog'))).allowed).toBe(true);
		expect((await limits.signIn(guess(60))).allowed).toBe(true);
	});

	it('SEC-API-05: a site has a total limit, whatever addresses it names', async () => {
		const attempt = (index: number, site: string) =>
			limits.signIn({
				...ada,
				site,
				subject: `user${String(index)}@example.test`,
				address: somewhere(index),
			});
		for (let index = 0; index < 100; index += 1)
			await open(await attempt(index, 'shop')).succeeded();
		expect(await attempt(100, 'shop')).toMatchObject({
			allowed: false,
			retryAfterSeconds: 10,
			report: true,
		});
		expect((await attempt(100, 'blog')).allowed).toBe(true);
		vi.advanceTimersByTime(10_000);
		expect((await attempt(100, 'shop')).allowed).toBe(true);
	});

	it('SEC-API-05: one visitor cannot use up the total limit of a site', async () => {
		const flood = (index: number) => ({
			...ada,
			site: 'shop',
			subject: `user${String(index)}@example.test`,
		});
		for (let index = 0; index < 200; index += 1) {
			await limits.signIn(flood(index));
			await limits.allow('register', flood(index));
		}
		const visitor = { ...flood(0), address: somewhere(1) };
		expect((await limits.signIn(visitor)).allowed).toBe(true);
		expect((await limits.allow('register', visitor)).allowed).toBe(true);
	});

	it('SEC-API-05: a flood of the public form does not lock out the users of the site', async () => {
		const shop = { ...ada, site: 'shop' };
		await open(await limits.signIn(shop)).succeeded();
		const stranger = (index: number) => ({
			...shop,
			subject: `user${String(index)}@example.test`,
			address: somewhere(index),
		});
		for (let index = 0; index < 200; index += 1) await limits.signIn(stranger(index));
		expect((await limits.signIn(stranger(200))).allowed).toBe(false);
		expect((await limits.allow('register', stranger(200))).allowed).toBe(false);

		expect((await limits.signIn(shop)).allowed).toBe(true);
		expect((await limits.allow('totp', shop)).allowed).toBe(true);
		expect((await limits.allow('reset', shop)).allowed).toBe(true);
	});

	it('SEC-API-05: sign-ins from known addresses have a total limit too', async () => {
		const one = (index: number) => ({ ...ada, site: 'shop', address: somewhere(index) });
		for (let index = 0; index < 101; index += 1) {
			await open(await limits.signIn(one(index))).succeeded();
			vi.advanceTimersByTime(1_000);
		}
		vi.advanceTimersByTime(10_000);
		const results: boolean[] = [];
		for (let index = 0; index < 101; index += 1)
			results.push((await limits.signIn(one(index))).allowed);
		expect(results.indexOf(false)).toBe(100);
	});

	it('SEC-API-05: guesses at one account through many sites still share its limit', async () => {
		for (let index = 0; index < 100; index += 1)
			await fail({ ...ada, site: `site${String(index % 5)}`, address: somewhere(index) });
		expect((await limits.signIn({ ...ada, address: somewhere(200) })).allowed).toBe(false);
	});

	it('successful sign-ins from a shared address do not count as failures', async () => {
		for (let index = 0; index < 150; index += 1) {
			const subject = `user${String(index)}@example.test`;
			await open(await limits.signIn({ ...ada, subject })).succeeded();
			vi.advanceTimersByTime(1_500);
		}
	});

	it('an attempt that was never checked does not count', async () => {
		for (let index = 0; index < 20; index += 1) {
			await open(await limits.signIn(ada)).cancelled();
		}
		await fail(ada, FREE_FAILURES);
	});

	it('SEC-DATA-05: reports a flood once or twice, not every request of it', async () => {
		await fail(ada, FREE_FAILURES);
		let reports = 0;
		for (let index = 0; index < 40; index += 1) {
			const refused = await limits.signIn(ada);
			if (!refused.allowed && refused.report) reports += 1;
		}
		expect(reports).toBeGreaterThan(0);
		expect(reports).toBeLessThanOrEqual(2);
	});

	it('still limits the account when the address is unknown', async () => {
		const attempt = { ...ada, address: undefined };
		await fail(attempt, FREE_FAILURES);
		expect((await limits.signIn(attempt)).allowed).toBe(false);
	});
});

describe('registration, reset requests and links', () => {
	it.each([
		['register', 10],
		['reset', 5],
		['link', 10],
	] as const)(
		'SEC-AUTH-04: limits %s for one account from one address',
		async (action, count) => {
			for (let index = 0; index < count; index += 1) {
				expect((await limits.allow(action, ada)).allowed).toBe(true);
			}
			expect((await limits.allow(action, ada)).allowed).toBe(false);
			// Each action has its own counters.
			const other = action === 'reset' ? 'link' : 'reset';
			expect((await limits.allow(other, ada)).allowed).toBe(true);
		},
	);

	it.each(['register', 'reset', 'link'] as const)(
		'SEC-AUTH-04: limits %s by address and by account',
		async (action) => {
			for (let index = 0; index < 30; index += 1) {
				const subject = `user${String(index)}@example.test`;
				expect((await limits.allow(action, { ...ada, subject })).allowed).toBe(true);
			}
			expect((await limits.allow(action, ada)).allowed).toBe(false);
			for (let index = 0; index < 20; index += 1) {
				const attempt = { ...ada, address: somewhere(index) };
				expect((await limits.allow(action, attempt)).allowed).toBe(true);
			}
			const late = { ...ada, address: somewhere(99) };
			expect((await limits.allow(action, late)).allowed).toBe(false);
		},
	);
});

describe('counters', () => {
	it('SEC-DATA-03: keys carry neither the e-mail nor the token nor the address', async () => {
		const keys: string[] = [];
		const spied = createAttemptLimits((options) => {
			const counter = memoryCounter(options);
			const consume = counter.consume.bind(counter);
			counter.consume = (key, ...rest) => {
				keys.push(`${options.keyPrefix ?? ''}:${String(key)}`);
				return consume(key, ...rest);
			};
			return counter;
		});
		await spied.signIn(ada);
		await spied.allow('link', { ...ada, subject: 'secret-token' });
		await spied.signIn({ ...ada, site: 'shop' });
		expect(keys.length).toBeGreaterThan(4);
		expect(keys.join()).not.toMatch(/ada|example|secret/i);
		expect(keys.join()).not.toContain(ada.address);
		// The ACL of the Valkey user allows this prefix only.
		for (const key of keys) expect(key).toMatch(/^vrata:rl:/);
	});

	it('SEC-AUTH-04: go on in memory while Valkey is away, and the log has no command', async () => {
		vi.useRealTimers();
		const warn = vi.fn();
		const password = randomToken();
		const counters = connectCounters(
			// Port 1 on loopback: nothing listens.
			{ url: 'redis://127.0.0.1:1', user: 'vrata', password: new Secret(password) },
			{ warn } as unknown as Logger,
		);
		limits = withProof(createAttemptLimits(counters.counter));
		await fail(ada, FREE_FAILURES);
		expect(await limits.signIn(ada)).toMatchObject({ allowed: false, retryAfterSeconds: 30 });
		const bob = { ...ada, subject: 'bob@example.test' };
		for (let index = 0; index < 2 * FREE_FAILURES; index += 1) {
			await open(await limits.signIn(bob)).succeeded();
			await open(await limits.signIn(bob)).cancelled();
		}
		await vi.waitFor(() => {
			expect(warn).toHaveBeenCalled();
		});
		counters.close();
		expect(JSON.stringify(warn.mock.calls)).not.toContain(password);
	});
});

describe('clientKey', () => {
	it.each([
		['203.0.113.7', '203.0.113.7'],
		['::ffff:203.0.113.7', '203.0.113.7'],
		// The same address in hex: as an IPv6 network, all IPv4 visitors would share one limit.
		['::ffff:cb00:7107', '203.0.113.7'],
		['0:0:0:0:0:FFFF:cb00:7107', '203.0.113.7'],
		['0:0:0:0:0:ffff:203.0.113.7', '203.0.113.7'],
		['::fffe:cb00:7107', '0:0:0:0::/64'],
		['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
		['2001:0db8:0001:0002::1', '2001:db8:1:2::/64'],
		['2001:db8:1:2::203.0.113.7', '2001:db8:1:2::/64'],
		['2001:db8::1', '2001:db8:0:0::/64'],
		['::1', '0:0:0:0::/64'],
		['fe80::1%eth0', 'fe80:0:0:0::/64'],
	])('SEC-AUTH-04: %s counts as %s', (address, key) => {
		expect(clientKey(address)).toBe(key);
	});
});
