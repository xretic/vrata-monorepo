// SPDX-License-Identifier: Apache-2.0
import { challengeRequired, interactionError, weakPassword } from '@vrata/contracts/interaction';
import type { z } from 'zod';
import { solveChallenge } from '../lib/solve-challenge';
import type { ApiFailure, ApiResult } from './result';

const TIMEOUT_MS = 15_000;
const UNAVAILABLE: ApiFailure = { ok: false, error: 'unavailable' };

interface Answer {
	readonly ok: boolean;
	readonly data: unknown;
}

async function post(path: `/${string}`, body: object): Promise<Answer | undefined> {
	try {
		const response = await fetch(path, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			credentials: 'same-origin',
			cache: 'no-store',
			redirect: 'error',
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		return { ok: response.ok, data: await response.json() };
	} catch {
		return undefined;
	}
}

/**
 * Posts JSON to our own origin (SEC-SESS-03) and checks the answer against the contract. Never
 * throws: every failure becomes one of the fixed error codes. When the idp asks for a proof of work
 * (SEC-AUTH-04), does it and sends the same again, once.
 */
export async function postJson<T extends z.ZodType>(
	path: `/${string}`,
	body: object,
	answer: T,
): Promise<ApiResult<z.infer<T>>> {
	let given = await post(path, body);
	const asked = challengeRequired.safeParse(given?.data);
	if (asked.success) {
		const proof = await solveChallenge(asked.data.challenge);
		if (proof === undefined) return UNAVAILABLE;
		given = await post(path, { ...body, proof });
	}
	if (given === undefined) return UNAVAILABLE;
	if (given.ok) {
		const parsed = answer.safeParse(given.data);
		return parsed.success ? { ok: true, value: parsed.data } : UNAVAILABLE;
	}
	const weak = weakPassword.safeParse(given.data);
	if (weak.success) return { ok: false, error: 'weak_password', reason: weak.data.reason };
	const failed = interactionError.or(challengeRequired).safeParse(given.data);
	return failed.success ? { ok: false, error: failed.data.error } : UNAVAILABLE;
}
