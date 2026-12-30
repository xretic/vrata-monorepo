// SPDX-License-Identifier: Apache-2.0
// SEC-AUTH-04: a proof of work for tries that look like an attack. It makes guessing from many addresses
// cost something and tells nobody whether an account exists: the answer depends on the counters of
// attempt-limits.ts only, and those count unknown accounts too.

import {
	createWorkChallenge,
	sha256,
	verifyWorkProof,
	type WorkChallenge,
	type WorkProof,
} from '@vrata/crypto';
import { RateLimiterRes } from 'rate-limiter-flexible';
import { memoryCounter, type CounterFactory } from './attempt-limits.js';

export interface ChallengeFor {
	readonly action: string;
	readonly realmId: string;
	/** The typed e-mail. */
	readonly subject: string;
}

export interface Challenges {
	create(what: ChallengeFor): WorkChallenge;
	/** True once per proof, and only for what the challenge was made for. */
	accept(what: ChallengeFor, proof: WorkProof | undefined): Promise<boolean>;
}

/** Longer than a challenge lives, so that a used proof is not forgotten before it expires. */
const REMEMBER_SECONDS = 600;

const contextOf = ({ action, realmId, subject }: ChallengeFor) =>
	JSON.stringify([action, realmId, subject.trim().toLowerCase()]);

export function createChallenges(
	/** VRATA_COOKIE_KEYS, newest first; packages/crypto derives a key of its own from them. */
	keys: readonly string[],
	counter: CounterFactory = memoryCounter,
	now: () => number = Date.now,
): Challenges {
	const used = counter({ keyPrefix: 'vrata:rl:proof', points: 1, duration: REMEMBER_SECONDS });
	const seconds = () => Math.floor(now() / 1000);
	return {
		create: (what) => createWorkChallenge(keys, contextOf(what), seconds()),
		async accept(what, proof) {
			if (proof === undefined) return false;
			if (!verifyWorkProof(keys, contextOf(what), proof, seconds())) return false;
			try {
				await used.consume(Buffer.from(sha256(proof.signature)).toString('base64url'));
				return true;
			} catch (error) {
				if (error instanceof RateLimiterRes) return false;
				throw error;
			}
		},
	};
}
