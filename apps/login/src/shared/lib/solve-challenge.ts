// SPDX-License-Identifier: Apache-2.0
import type { WorkChallenge, WorkProof } from '@vrata/contracts/interaction';

/** Hashes that are started together; the page stays usable in between. */
const BATCH = 1_000;

/**
 * Finds the number behind the hash (SEC-AUTH-04). With the browser's own SHA-256 on the page itself: no
 * worker, no WebAssembly, no third party, so the CSP stays as it is. `undefined` if there is none.
 */
export async function solveChallenge({
	salt,
	challenge,
	maxNumber,
	expires,
	signature,
}: WorkChallenge): Promise<WorkProof | undefined> {
	const encoder = new TextEncoder();
	const wanted = Array.from({ length: 32 }, (_, at) =>
		Number.parseInt(challenge.slice(at * 2, at * 2 + 2), 16),
	);
	for (let from = 0; from <= maxNumber; from += BATCH) {
		const hashes = await Promise.all(
			Array.from({ length: Math.min(BATCH, maxNumber - from + 1) }, (_, index) =>
				crypto.subtle.digest('SHA-256', encoder.encode(`${salt}.${String(from + index)}`)),
			),
		);
		const found = hashes.findIndex((hash) => {
			const bytes = new Uint8Array(hash);
			return wanted.every((byte, at) => bytes[at] === byte);
		});
		if (found >= 0) return { salt, number: from + found, expires, signature };
	}
	return undefined;
}
