// SPDX-License-Identifier: Apache-2.0
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

type BytesLike = string | Uint8Array;

/** createHash().update() takes both forms itself (strings as UTF-8); refuse everything else. */
function checked(input: BytesLike, fn: string): BytesLike {
	if (typeof input !== 'string' && !(input instanceof Uint8Array)) {
		throw new TypeError(`${fn}: input must be a string or Uint8Array`);
	}
	return input;
}

/** SHA-256 of a UTF-8 string or bytes. For lookups of high-entropy secrets, never passwords. */
export function sha256(input: BytesLike): Uint8Array {
	return new Uint8Array(createHash('sha256').update(checked(input, 'sha256')).digest());
}

/** HMAC-SHA-256 (RFC 2104), for protocols that sign their messages with a shared secret. */
export function hmacSha256(key: BytesLike, message: BytesLike): Uint8Array {
	return new Uint8Array(
		createHmac('sha256', checked(key, 'hmacSha256'))
			.update(checked(message, 'hmacSha256'))
			.digest(),
	);
}

/**
 * Constant-time equality for secrets. Both sides are hashed first, so the comparison runs on
 * equal-length buffers and its timing reveals neither content nor length.
 */
export function safeEqual(a: BytesLike, b: BytesLike): boolean {
	const left = createHash('sha256').update(checked(a, 'safeEqual')).digest();
	const right = createHash('sha256').update(checked(b, 'safeEqual')).digest();
	return timingSafeEqual(left, right);
}
