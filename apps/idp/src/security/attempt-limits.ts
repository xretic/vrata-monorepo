// SPDX-License-Identifier: Apache-2.0
// SEC-AUTH-04 (B1.12): limits on what anybody can try without signing in, per address, per account
// and per pair of both. An attempt is counted before the password is hashed, so a burst of
// parallel guesses gets no further than the same guesses one by one, and it costs no argon2 work
// (threat A15). The counters are in Valkey, shared by all instances; while Valkey is away each
// instance counts for itself instead of letting everything through or locking everybody out.

import { sha256 } from '@vrata/crypto';
import {
	RateLimiterMemory,
	RateLimiterRes,
	type IRateLimiterOptions,
	type RateLimiterAbstract,
} from 'rate-limiter-flexible';
import { clientKey } from './client-address.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Wrong passwords in a row for one account from one address before the first pause. */
export const FREE_FAILURES = 5;
/** 30 s after the first five failures, twice as long after each further five, at most 15 min. */
const FIRST_PAUSE = 30;
const LONGEST_PAUSE = 15 * MINUTE;

const RULES = {
	/**
	 * SEC-API-05: everything one site sends to the headless API. A short window, so that a burst
	 * cannot hold the places for argon2 work that all organizations share for long. Counted after
	 * `burst`: what one visitor sends beyond that must not use up the limit of the whole site.
	 */
	site: { points: 100, duration: 10 },
	/**
	 * The same for sign-ins from where the account has signed in before, and for steps without argon2 work.
	 * Apart, so that strangers who flood the public form of a site do not lock out the users it has.
	 */
	siteKnown: { points: 100, duration: 10 },
	siteLight: { points: 100, duration: 10 },
	/** Requests of any kind that can cost argon2 work, from one address. */
	burst: { points: 60, duration: MINUTE },
	addressFailures: { points: 100, duration: HOUR },
	accountFailures: { points: 100, duration: HOUR },
	pairFailures: { points: FREE_FAILURES, duration: 15 * MINUTE },
	/** How many pauses a pair has had; decides how long the next one is. */
	pauses: { points: 1, duration: DAY },
	/** Addresses from which the account has signed in. Timers in memory overflow after 24 days. */
	known: { points: 1, duration: 20 * DAY },
	registerAddress: { points: 30, duration: HOUR },
	registerAccount: { points: 20, duration: HOUR },
	registerPair: { points: 10, duration: HOUR },
	resetAddress: { points: 30, duration: HOUR },
	resetAccount: { points: 20, duration: HOUR },
	resetPair: { points: 5, duration: HOUR },
	linkAddress: { points: 30, duration: HOUR },
	linkAccount: { points: 20, duration: HOUR },
	linkPair: { points: 10, duration: HOUR },
} satisfies Record<string, { points: number; duration: number }>;
type Rule = keyof typeof RULES;

/** Builds the counter of one rule; the Valkey one is in valkey.ts. */
export type CounterFactory = (options: IRateLimiterOptions) => RateLimiterAbstract;
export const memoryCounter: CounterFactory = (options) => new RateLimiterMemory(options);

export interface Refusal {
	readonly allowed: false;
	readonly retryAfterSeconds: number;
	/** Only about once per window: a flood must not fill the audit log too. */
	readonly report: boolean;
}

export interface SignInAttempt {
	readonly allowed: true;
	/** The password was right. */
	succeeded(): Promise<void>;
	/** The password was wrong, or the account may not sign in. */
	failed(): Promise<void>;
	/** Nothing was checked, because the server was busy. */
	cancelled(): Promise<void>;
}

/**
 * What else is limited: `link` is a password sent with a token from an e-mail. `totp` counts only
 * against the totals: wrong codes are counted per user, in the database (SEC-AUTH-08).
 */
export type LimitedAction = 'register' | 'reset' | 'link' | 'totp';

export interface Attempt {
	readonly realmId: string;
	/** The typed e-mail or the token of the link; only a hash of it is stored. */
	readonly subject: string;
	/** Unknown only when a proxy or the login app is set up wrongly: then the rest applies. */
	readonly address: string | undefined;
	/**
	 * The client that named the address on the headless API; absent when we saw the address
	 * ourselves. SEC-API-05: its addresses are counted apart, because they may be false.
	 */
	readonly site?: string;
}

export interface AttemptLimits {
	signIn(attempt: Attempt): Promise<SignInAttempt | Refusal>;
	allow(action: LimitedAction, attempt: Attempt): Promise<{ readonly allowed: true } | Refusal>;
}

function pauseSeconds(pauses: number): number {
	return Math.min(FIRST_PAUSE * 2 ** (pauses - 1), LONGEST_PAUSE);
}

/** The same key for an account however its e-mail is typed: the database ignores case too. */
function keysOf({ realmId, subject, address, site }: Attempt) {
	const hash = (...parts: string[]) =>
		Buffer.from(sha256(JSON.stringify(parts))).toString('base64url');
	const account = subject.trim().toLowerCase();
	const network = address === undefined ? undefined : clientKey(address);
	const client =
		network === undefined || site === undefined ? network : hash('site', site, network);
	return {
		site: site === undefined ? undefined : hash(site),
		address: client,
		account: hash(realmId, account),
		pair: hash(realmId, account, client ?? ''),
	};
}

export function createAttemptLimits(counter: CounterFactory = memoryCounter): AttemptLimits {
	const counters = new Map<Rule, RateLimiterAbstract>();
	const rule = (name: Rule): RateLimiterAbstract => {
		const existing = counters.get(name);
		if (existing !== undefined) return existing;
		const created = counter({ keyPrefix: `vrata:rl:${name}`, ...RULES[name] });
		counters.set(name, created);
		return created;
	};

	/** Counts one attempt against a rule; answers which one it is in the current window. */
	async function spend(name: Rule, key: string): Promise<number | Refusal> {
		try {
			return (await rule(name).consume(key)).consumedPoints;
		} catch (error) {
			if (!(error instanceof RateLimiterRes)) throw error;
			return {
				allowed: false,
				retryAfterSeconds: Math.max(1, Math.ceil(error.msBeforeNext / 1000)),
				// A pause sets the counter to one above the limit, hence two.
				report: error.consumedPoints <= RULES[name].points + 2,
			};
		}
	}

	/** Counts against each rule in turn, up to the first that is used up. */
	async function spendAll(
		limits: readonly (readonly [Rule, string | undefined])[],
	): Promise<Refusal | undefined> {
		for (const [name, key] of limits) {
			const spent = key === undefined ? 0 : await spend(name, key);
			if (typeof spent !== 'number') return spent;
		}
		return undefined;
	}

	return {
		async signIn(attempt) {
			const keys = keysOf(attempt);
			// No lockout: guesses from everywhere stop at the limits of the account and of the site, but its
			// owner still signs in from an address that has done so before.
			const known = (await rule('known').get(keys.pair)) !== null;
			const flood = await spendAll([
				['burst', keys.address],
				[known ? 'siteKnown' : 'site', keys.site],
			]);
			if (flood !== undefined) return flood;
			const place = await spend('pairFailures', keys.pair);
			if (typeof place !== 'number') return place;
			const spray = await spendAll([['addressFailures', keys.address]]);
			if (spray !== undefined) return spray;
			if (!known) {
				const full = await spend('accountFailures', keys.account);
				if (typeof full !== 'number') return full;
			}
			const giveBack = async () => {
				if (keys.address !== undefined) await rule('addressFailures').reward(keys.address);
				if (!known) await rule('accountFailures').reward(keys.account);
			};
			return {
				allowed: true,
				async succeeded() {
					await giveBack();
					await rule('pairFailures').delete(keys.pair);
					await rule('pauses').delete(keys.pair);
					await rule('known').set(keys.pair, 1, RULES.known.duration);
				},
				async failed() {
					// Only the last of several parallel attempts, so that they cause one pause.
					if (place < FREE_FAILURES) return;
					const { consumedPoints } = await rule('pauses').penalty(keys.pair);
					await rule('pairFailures').block(keys.pair, pauseSeconds(consumedPoints));
				},
				async cancelled() {
					await giveBack();
					await rule('pairFailures').reward(keys.pair);
				},
			};
		},
		async allow(action, attempt) {
			const keys = keysOf(attempt);
			const refused = await spendAll([
				['burst', keys.address],
				[action === 'totp' || action === 'reset' ? 'siteLight' : 'site', keys.site],
				...(action === 'totp'
					? []
					: ([
							[`${action}Pair`, keys.pair],
							[`${action}Address`, keys.address],
							[`${action}Account`, keys.account],
						] as const)),
			]);
			return refused ?? { allowed: true };
		},
	};
}
