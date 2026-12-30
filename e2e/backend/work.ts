// SPDX-License-Identifier: Apache-2.0
// Proof of work (SEC-AUTH-04), as the idp asks for it after many failures; here for one address only.
import type { WorkChallenge, WorkProof } from '@vrata/contracts/interaction';
import { base64url } from 'jose';

export const UNDER_ATTACK = 'under-attack@example.test';
/** Signature → what it expects. Each is good once. */
const open = new Map<string, { salt: string; number: number }>();

const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(16)));

export async function askForWork(): Promise<WorkChallenge> {
	const [salt, signature, number, maxNumber] = [random(), random(), 4_321, 5_000];
	const text = new TextEncoder().encode(`${salt}.${String(number)}`);
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', text));
	open.set(signature, { salt, number });
	return {
		salt,
		challenge: Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join(''),
		maxNumber,
		expires: Math.floor(Date.now() / 1000) + 300,
		signature,
	};
}

export function solved(proof: WorkProof | undefined): boolean {
	if (proof === undefined) return false;
	const expected = open.get(proof.signature);
	open.delete(proof.signature);
	return expected?.salt === proof.salt && expected.number === proof.number;
}
