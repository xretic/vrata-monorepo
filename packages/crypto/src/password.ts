// SPDX-License-Identifier: Apache-2.0
// argon2id password hashing (ADR-0011, SEC-AUTH-01). PHC strings only.

import { argon2id, hash, verify } from 'argon2';
import { ARGON2, ARGON2_STORED_LIMITS, MAX_PASSWORD_BYTES } from './params.js';

/** `$argon2id$v=19$m=…,t=…,p=…$salt$hash` with unpadded standard base64 parts. */
const PHC = /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

interface PhcParams {
  readonly version: number;
  readonly memoryCostKiB: number;
  readonly timeCost: number;
  readonly parallelism: number;
  readonly saltLength: number;
  readonly hashLength: number;
}

function parsePhc(phc: string): PhcParams | undefined {
  const match = PHC.exec(phc);
  if (match === null) return undefined;
  const [, version, memory, time, parallelism, salt, digest] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  return {
    version: Number(version),
    memoryCostKiB: Number(memory),
    timeCost: Number(time),
    parallelism: Number(parallelism),
    saltLength: Buffer.from(salt, 'base64').length,
    hashLength: Buffer.from(digest, 'base64').length,
  };
}

function passwordBytes(password: unknown, fn: string): number {
  if (typeof password !== 'string') throw new TypeError(`${fn}: password must be a string`);
  return Buffer.byteLength(password);
}

/** Hashes a password with the current argon2id parameters; returns a PHC string. */
export async function hashPassword(password: string): Promise<string> {
  const size = passwordBytes(password, 'hashPassword');
  if (size === 0 || size > MAX_PASSWORD_BYTES) {
    throw new RangeError(
      `hashPassword: password must be 1 to ${String(MAX_PASSWORD_BYTES)} UTF-8 bytes`,
    );
  }
  return hash(password, {
    type: argon2id,
    memoryCost: ARGON2.memoryCostKiB,
    timeCost: ARGON2.timeCost,
    parallelism: ARGON2.parallelism,
    hashLength: ARGON2.hashLength,
    version: ARGON2.version,
  });
}

function affordable(params: PhcParams): boolean {
  return (
    params.memoryCostKiB <= ARGON2_STORED_LIMITS.memoryCostKiB &&
    params.timeCost <= ARGON2_STORED_LIMITS.timeCost &&
    params.parallelism <= ARGON2_STORED_LIMITS.parallelism
  );
}

/**
 * Verifies a password against a stored PHC string. Returns false (never throws) for a wrong
 * password, an empty or oversized one, or a stored value that is not an argon2id PHC string or
 * asks for more than `ARGON2_STORED_LIMITS`, so
 * every failure looks the same to the caller (SEC-AUTH-03 is the caller's job).
 */
export async function verifyPassword(phc: string, password: string): Promise<boolean> {
  if (typeof phc !== 'string') throw new TypeError('verifyPassword: phc must be a string');
  const size = passwordBytes(password, 'verifyPassword');
  if (size === 0 || size > MAX_PASSWORD_BYTES) return false;
  const params = parsePhc(phc);
  if (params === undefined || !affordable(params)) return false;
  try {
    return await verify(phc, password);
  } catch {
    // A PHC string that matches the pattern but that the reference implementation rejects.
    return false;
  }
}

/**
 * True when a stored hash should be replaced after the next successful login: different
 * argon2id parameters, salt or tag length, or not an argon2id PHC string at all.
 */
export function needsRehash(phc: string): boolean {
  if (typeof phc !== 'string') throw new TypeError('needsRehash: phc must be a string');
  const params = parsePhc(phc);
  if (params === undefined) return true;
  return (
    params.version !== ARGON2.version ||
    params.memoryCostKiB !== ARGON2.memoryCostKiB ||
    params.timeCost !== ARGON2.timeCost ||
    params.parallelism !== ARGON2.parallelism ||
    params.saltLength !== ARGON2.saltLength ||
    params.hashLength !== ARGON2.hashLength
  );
}
