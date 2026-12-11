// SPDX-License-Identifier: Apache-2.0
import { createHash, timingSafeEqual } from 'node:crypto';
import { CryptoInputError } from './errors.js';

type Input = string | Uint8Array;

function toBytes(input: Input, name: string): Uint8Array {
  if (typeof input === 'string') {
    // UTF-8 encoding turns every lone surrogate into U+FFFD, so two different strings would
    // compare equal.
    if (!input.isWellFormed()) throw new CryptoInputError(`${name} must be well-formed Unicode`);
    return Buffer.from(input, 'utf8');
  }
  if (input instanceof Uint8Array) return input;
  throw new CryptoInputError(`${name} must be a string or a Uint8Array`);
}

/** SHA-256 of a string (UTF-8) or bytes. For tokens and codes, never for passwords. */
export function sha256(input: Input): Uint8Array {
  return new Uint8Array(createHash('sha256').update(toBytes(input, 'input')).digest());
}

/**
 * Constant-time equality. Both sides are hashed first, so timingSafeEqual always gets
 * equal-length inputs and only the input lengths affect the time taken.
 */
export function safeEqual(a: Input, b: Input): boolean {
  return timingSafeEqual(sha256(toBytes(a, 'a')), sha256(toBytes(b, 'b')));
}
