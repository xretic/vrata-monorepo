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

/**
 * Failures of one account or address in an hour, or registrations and resets, after which a browser must
 * show some work for each further try (challenge.ts). The limits below still apply.
 */
export const CHALLENGE_AFTER = 10;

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
	/** Which totals have been reported to the audit log. */
	reports: { points: 1, duration: HOUR },
} satisfies Record<string, { points: number; duration: number }>;
type Rule = keyof typeof RULES;

/** Builds the counter of one rule; the Valkey one is in valkey.ts. */
export type CounterFactory = (options: IRateLimiterOptions) => RateLimiterAbstract;
export const memoryCounter: CounterFactory = (options) => new RateLimiterMemory(options);

export interface Refusal {
	readonly allowed: false;
	readonly reason: 'limit';
	readonly retryAfterSeconds: number;
	/** Only about once per window: a flood must not fill the audit log too. */
	readonly report: boolean;
}

/** So many tries before this one that it needs a proof of work. Never on the headless API. */
export interface ProofNeeded {
	readonly allowed: false;
	readonly reason: 'proof';
	readonly report: boolean;
}

/** Whether the request came with a valid proof of work. Asked once at most: a proof is good for one try. */
type ProofCheck = () => Promise<boolean>;
const noProof: ProofCheck = () => Promise.resolve(false);

interface Allowed {
	readonly allowed: true;
}

export interface SignInAttempt extends Allowed {
	/** Nothing was checked: the server was busy. */
	cancelled(): Promise<void>;
	/** The password was right. */
	succeeded(): Promise<void>;
	/** The password was wrong, or the account may not sign in. */
	failed(): Promise<void>;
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
	signIn(attempt: Attempt, proven?: ProofCheck): Promise<SignInAttempt | Refusal | ProofNeeded>;
	allow(
		action: LimitedAction,
		attempt: Attempt,
		proven?: ProofCheck,
	): Promise<Allowed | Refusal | ProofNeeded>;
}

/** A total of failures or tries. One that is not enforced only decides about the proof of work. */
interface Total {
	readonly rule:
		| 'addressFailures'
		| 'accountFailures'
		| `${'register' | 'reset' | 'link'}${'Pair' | 'Address' | 'Account'}`;
	readonly key: string;
	readonly enforced: boolean;
}

/** One try that was counted, and until when it counts. */
interface Spent {
	readonly rule: Rule;
	readonly key: string;
	readonly count: number;
	readonly until: number;
	readonly refusal?: Refusal;
}
/** Longer than a call to Valkey takes. */
const REFUND_MARGIN_MS = 5_000;

function pauseSeconds(pauses: number): number {
	return Math.min(FIRST_PAUSE * 2 ** (pauses - 1), LONGEST_PAUSE);
}

/** The same key for an account however its e-mail is typed: the database ignores case too. */
function keysOf({ realmId, subject, address, site }: Attempt) {
	const hash = (...parts: string[]) =>
		Buffer.from(sha256(JSON.stringify(parts))).toString('base64url');
	const account = subject.trim().toLowerCase();
	const network = address === undefined ? undefined : clientKey(address);
	// SEC-DATA-03: hashed as well, so that the address itself is not in Valkey.
	const client =
		network === undefined
			? undefined
			: site === undefined
				? hash('address', network)
				: hash('site', site, network);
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

	/** Counts one attempt against a rule. Unless the rule is enforced it never refuses. */
	async function spend(name: Rule, key: string, enforced = true): Promise<Spent> {
		// Taken before the call, so `until` is never later than the real end of the window.
		const start = Date.now();
		const spent = ({ consumedPoints, msBeforeNext }: RateLimiterRes) => ({
			rule: name,
			key,
			count: consumedPoints,
			until: start + msBeforeNext,
		});
		if (!enforced) return spent(await rule(name).penalty(key));
		try {
			return spent(await rule(name).consume(key));
		} catch (error) {
			if (!(error instanceof RateLimiterRes)) throw error;
			return {
				...spent(error),
				refusal: {
					allowed: false,
					reason: 'limit',
					retryAfterSeconds: Math.max(1, Math.ceil(error.msBeforeNext / 1000)),
					// A pause sets the counter to one above the limit, hence two.
					report: error.consumedPoints <= RULES[name].points + 2,
				},
			};
		}
	}

	/** Counts against each rule in turn, up to the first that is used up. */
	async function spendAll(
		limits: readonly (readonly [Rule, string | undefined])[],
	): Promise<Refusal | undefined> {
		for (const [name, key] of limits) {
			const refusal = key === undefined ? undefined : (await spend(name, key)).refusal;
			if (refusal !== undefined) return refusal;
		}
		return undefined;
	}

	/**
	 * Not at the end of a window: the counter starts again from 0 by itself, and a refund after that
	 * would start it below 0, which is one more guess for the next window.
	 */
	async function giveBack(all: readonly Spent[]) {
		for (const { rule: name, key, until } of all)
			if (Date.now() + REFUND_MARGIN_MS < until) await rule(name).reward(key);
	}
	/** True once per window of an hour. */
	async function firstReport(what: string, { rule: name, key }: Total): Promise<boolean> {
		const { consumedPoints } = await rule('reports').penalty(`${what}:${name}:${key}`);
		return consumedPoints === 1;
	}

	/**
	 * Counts a try against all totals, or against none of them when it is refused or needs a proof
	 * first. Otherwise tries that cost nothing would bring the owner of an account closer to its limit.
	 */
	async function spendTotals(
		totals: readonly Total[],
		asks: boolean,
		proven: ProofCheck,
	): Promise<Refusal | ProofNeeded | readonly Spent[]> {
		let shown = !asks;
		if (asks) {
			let many: Total | undefined;
			let full = false;
			for (const total of totals) {
				const count = (await rule(total.rule).get(total.key))?.consumedPoints ?? 0;
				if (count >= CHALLENGE_AFTER) many ??= total;
				if (total.enforced && count >= RULES[total.rule].points) full = true;
			}
			// With a limit used up a proof would not help.
			if (many !== undefined && !full) {
				shown = await proven();
				if (!shown)
					return {
						allowed: false,
						reason: 'proof',
						report: await firstReport('proof', many),
					};
			}
		}
		const spent: Spent[] = [];
		let many: Total | undefined;
		for (const total of totals) {
			const one = await spend(total.rule, total.key, total.enforced);
			spent.push(one);
			if (one.refusal !== undefined) {
				await giveBack(spent);
				return { ...one.refusal, report: await firstReport('limit', total) };
			}
			if (one.count > CHALLENGE_AFTER) many ??= total;
		}
		// Parallel tries can all have read the count before the others were added to it.
		if (many === undefined || shown || (await proven())) return spent;
		await giveBack(spent);
		return { allowed: false, reason: 'proof', report: await firstReport('proof', many) };
	}

	return {
		async signIn(attempt, proven = noProof) {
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
			if (place.refusal !== undefined) return place.refusal;
			const totals: readonly Total[] = [
				...(keys.address === undefined
					? []
					: [{ rule: 'addressFailures', key: keys.address, enforced: true } as const]),
				// SEC-AUTH-03: counted from a known address too. Otherwise whoever shares it could tell by the
				// request for a proof that the account exists.
				{ rule: 'accountFailures', key: keys.account, enforced: !known },
			];
			const spent = await spendTotals(totals, attempt.site === undefined, proven);
			if ('allowed' in spent) {
				await giveBack([place]);
				return spent;
			}
			return {
				allowed: true,
				async succeeded() {
					await giveBack(spent);
					await rule('pairFailures').delete(keys.pair);
					await rule('pauses').delete(keys.pair);
					await rule('known').set(keys.pair, 1, RULES.known.duration);
				},
				async failed() {
					// Only the last of several parallel attempts, so that they cause one pause.
					if (place.count < FREE_FAILURES) return;
					const { consumedPoints } = await rule('pauses').penalty(keys.pair);
					await rule('pairFailures').block(keys.pair, pauseSeconds(consumedPoints));
				},
				async cancelled() {
					await giveBack([...spent, place]);
				},
			};
		},
		async allow(action, attempt, proven = noProof) {
			const keys = keysOf(attempt);
			const flood = await spendAll([
				['burst', keys.address],
				[action === 'totp' || action === 'reset' ? 'siteLight' : 'site', keys.site],
			]);
			if (flood !== undefined) return flood;
			if (action === 'totp') return { allowed: true };
			const totals: readonly Total[] = [
				{ rule: `${action}Pair`, key: keys.pair, enforced: true },
				...(keys.address === undefined
					? []
					: [{ rule: `${action}Address`, key: keys.address, enforced: true } as const]),
				{ rule: `${action}Account`, key: keys.account, enforced: true },
			];
			// A link from an e-mail is proof enough that somebody is there.
			const asks = attempt.site === undefined && action !== 'link';
			const spent = await spendTotals(totals, asks, proven);
			return 'allowed' in spent ? spent : { allowed: true };
		},
	};
}
