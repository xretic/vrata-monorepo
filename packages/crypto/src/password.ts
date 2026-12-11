// SPDX-License-Identifier: Apache-2.0
// argon2id password hashing (ADR-0011, SEC-AUTH-01) with Node.js' own implementation
// (`node:crypto.argon2`, OpenSSL), stored as a PHC string:
//   $argon2id$v=19$m=65536,t=3,p=1$<salt>$<tag>   (salt and tag: base64 without padding)
// The work runs on the libuv thread pool; callers bound concurrency (SEC-AUTH-05, idp).

import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { CryptoInputError } from './errors.js';
import { ARGON2, ARGON2_LIMITS, MAX_PASSWORD_BYTES } from './params.js';

const argon2Async = promisify(argon2);

interface Argon2Hash {
  readonly memoryKiB: number;
  readonly passes: number;
  readonly parallelism: number;
  readonly salt: Buffer;
  readonly tag: Buffer;
}

/** Digits without leading zeros, so one value has one spelling. */
const PHC =
  /^\$argon2id\$v=19\$m=([1-9]\d{0,9}),t=([1-9]\d{0,9}),p=([1-9]\d{0,9})\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

function passwordBytes(password: string): Buffer {
  if (typeof password !== 'string' || password.length === 0) {
    throw new CryptoInputError('password must be a non-empty string');
  }
  // Lone surrogates would all encode to U+FFFD and match each other.
  if (!password.isWellFormed()) throw new CryptoInputError('password must be well-formed Unicode');
  const bytes = Buffer.from(password, 'utf8');
  if (bytes.length > MAX_PASSWORD_BYTES) {
    throw new CryptoInputError(`password must be at most ${String(MAX_PASSWORD_BYTES)} bytes`);
  }
  return bytes;
}

function encode(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}

/** Strict base64 without padding: decoding and encoding again must give the same text. */
function decode(text: string, name: string, min: number, max: number): Buffer {
  const bytes = Buffer.from(text, 'base64');
  if (encode(bytes) !== text || bytes.length < min || bytes.length > max) {
    throw new CryptoInputError(`stored hash has an invalid ${name}`);
  }
  return bytes;
}

function inRange(value: number, max: number, name: string): number {
  if (value > max) throw new CryptoInputError(`stored hash has ${name} above the limit`);
  return value;
}

function parse(phc: string): Argon2Hash {
  const match = typeof phc === 'string' ? PHC.exec(phc) : null;
  if (match === null) throw new CryptoInputError('stored hash is not an argon2id PHC string');
  const [, m = '', t = '', p = '', salt = '', tag = ''] = match;
  const parallelism = inRange(Number(p), ARGON2_LIMITS.maxParallelism, 'parallelism');
  const memoryKiB = inRange(Number(m), ARGON2_LIMITS.maxMemoryKiB, 'memory');
  // RFC 9106: memory is at least 8 KiB per lane.
  if (memoryKiB < 8 * parallelism) {
    throw new CryptoInputError('stored hash has memory below 8 KiB per lane');
  }
  return {
    memoryKiB,
    passes: inRange(Number(t), ARGON2_LIMITS.maxPasses, 'passes'),
    parallelism,
    salt: decode(salt, 'salt', ARGON2_LIMITS.minSaltBytes, ARGON2_LIMITS.maxSaltBytes),
    tag: decode(tag, 'tag', ARGON2_LIMITS.minTagBytes, ARGON2_LIMITS.maxTagBytes),
  };
}

async function derive(password: Buffer, hash: Omit<Argon2Hash, 'tag'>, tagBytes: number) {
  return argon2Async('argon2id', {
    message: password,
    nonce: hash.salt,
    memory: hash.memoryKiB,
    passes: hash.passes,
    parallelism: hash.parallelism,
    tagLength: tagBytes,
  });
}

/** Hashes a password with the current parameters and a fresh random salt. */
export async function hashPassword(password: string): Promise<string> {
  const message = passwordBytes(password);
  const salt = randomBytes(ARGON2.saltBytes);
  const params = {
    memoryKiB: ARGON2.memoryKiB,
    passes: ARGON2.passes,
    parallelism: ARGON2.parallelism,
    salt,
  };
  const tag = await derive(message, params, ARGON2.tagBytes);
  return `$argon2id$v=${String(ARGON2.version)}$m=${String(params.memoryKiB)},t=${String(params.passes)},p=${String(params.parallelism)}$${encode(salt)}$${encode(tag)}`;
}

/**
 * True when the password matches the stored hash. A wrong password is `false`; a malformed or
 * out-of-limits stored hash throws CryptoInputError (corrupted data, not a login failure).
 */
export async function verifyPassword(phc: string, password: string): Promise<boolean> {
  const hash = parse(phc);
  const tag = await derive(passwordBytes(password), hash, hash.tag.length);
  return timingSafeEqual(tag, hash.tag);
}

/** True when the stored hash was made with other parameters than today's (rehash on login). */
export function needsRehash(phc: string): boolean {
  const hash = parse(phc);
  return (
    hash.memoryKiB !== ARGON2.memoryKiB ||
    hash.passes !== ARGON2.passes ||
    hash.parallelism !== ARGON2.parallelism ||
    hash.salt.length !== ARGON2.saltBytes ||
    hash.tag.length !== ARGON2.tagBytes
  );
}
