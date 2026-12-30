// SPDX-License-Identifier: Apache-2.0
// Proof of work (SEC-AUTH-04), the scheme of ALTCHA: the browser has to find the number behind a hash.
// Nothing is stored for a challenge. Its signature says that we made it, for what and until when; that
// a proof is used only once is up to the caller. The parts of the hash and of the signature are
// delimited, so none of them can be moved into its neighbour (ALTCHA's CVE-2025-68113).

import { createHash, createHmac, hkdfSync, randomInt } from 'node:crypto';
import { safeEqual } from './hash.js';
import { PROOF_OF_WORK } from './params.js';
import { randomToken } from './random.js';

export interface WorkChallenge {
	readonly salt: string;
	/** SHA-256 of `${salt}.${number}` in hex; `number` is what has to be found. */
	readonly challenge: string;
	/** The number is not larger. */
	readonly maxNumber: number;
	/** Seconds since 1970. */
	readonly expires: number;
	readonly signature: string;
}

export interface WorkProof {
	readonly salt: string;
	readonly number: number;
	readonly expires: number;
	readonly signature: string;
}

const INFO = 'vrata proof-of-work v1';

const answerOf = (salt: string, number: number): string =>
	createHash('sha256')
		.update(`${salt}.${String(number)}`)
		.digest('hex');

/** A key of its own, so that a signature made here means nothing where `secret` is used itself. */
function sign(secret: string, parts: readonly (string | number)[]): string {
	const key = new Uint8Array(hkdfSync('sha256', secret, '', INFO, 32));
	return createHmac('sha256', key).update(JSON.stringify(parts)).digest('base64url');
}

/** Newest first, like the cookie keys: the first signs, all of them are accepted. */
function checkedKeys(keys: readonly string[]): readonly [string, ...string[]] {
	const [newest, ...older] = keys;
	if (newest === undefined || keys.some((key) => key.length < PROOF_OF_WORK.minKeyLength)) {
		throw new TypeError('proof of work: needs at least one key, none of them short');
	}
	return [newest, ...older];
}

/** `context` says what the proof will be good for; it is not a secret and not part of the answer. */
export function createWorkChallenge(
	keys: readonly string[],
	context: string,
	nowSeconds: number,
): WorkChallenge {
	const [newest] = checkedKeys(keys);
	const salt = randomToken(PROOF_OF_WORK.saltBytes);
	const challenge = answerOf(salt, randomInt(PROOF_OF_WORK.maxNumber + 1));
	const expires = nowSeconds + PROOF_OF_WORK.lifetimeSeconds;
	return {
		salt,
		challenge,
		maxNumber: PROOF_OF_WORK.maxNumber,
		expires,
		signature: sign(newest, [context, salt, challenge, expires]),
	};
}

/** Whether the number was found, for this context and in time. */
export function verifyWorkProof(
	keys: readonly string[],
	context: string,
	{ salt, number, expires, signature }: WorkProof,
	nowSeconds: number,
): boolean {
	const accepted = checkedKeys(keys);
	if (expires <= nowSeconds) return false;
	const parts = [context, salt, answerOf(salt, number), expires];
	return accepted.some((key) => safeEqual(sign(key, parts), signature));
}
