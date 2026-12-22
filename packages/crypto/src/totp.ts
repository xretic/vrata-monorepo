// SPDX-License-Identifier: Apache-2.0
// TOTP (RFC 6238 over RFC 4226 HOTP, HMAC-SHA-1, 6 digits, 30 s). Written here instead of taking
// a dependency: the algorithm is a dozen lines and is pinned by the RFC test vectors in
// totp.test.ts. Replay protection is the caller's job: store the step `verifyTotp` returns and
// pass it back as `lastUsedStep`.

import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from './hash.js';
import { TOTP } from './params.js';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 without padding: the form authenticator apps take. */
export function base32Encode(bytes: Uint8Array): string {
  // One spare zero byte, so every 5-bit group can be read from a 16-bit window.
  const padded = Buffer.alloc(bytes.length + 1);
  padded.set(bytes);
  let out = '';
  for (let bit = 0; bit < bytes.length * 8; bit += 5) {
    const window = padded.readUInt16BE(bit >> 3);
    out += BASE32.charAt((window >> (11 - (bit & 7))) & 31);
  }
  return out;
}

/** A new TOTP secret from the CSPRNG. */
export function generateTotpSecret(): Uint8Array {
  return new Uint8Array(randomBytes(TOTP.secretBytes));
}

/** The 30-second step that contains `now`. */
export function totpStep(now: Date): number {
  return Math.floor(now.getTime() / 1000 / TOTP.periodSeconds);
}

function checkedSecret(secret: Uint8Array, fn: string): Uint8Array {
  if (!(secret instanceof Uint8Array) || secret.length < 16) {
    throw new TypeError(`${fn}: secret must be a Uint8Array of at least 16 bytes`);
  }
  return secret;
}

/** The code for one step (RFC 4226 dynamic truncation), zero-padded to 6 digits. */
export function totpCode(secret: Uint8Array, step: number): string {
  if (!Number.isSafeInteger(step) || step < 0) throw new RangeError('totpCode: bad step');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', checkedSecret(secret, 'totpCode')).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) & 0x0f;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP.digits).padStart(TOTP.digits, '0');
}

/**
 * Checks `code` against the steps around `now` (±`TOTP.window`) that are later than
 * `lastUsedStep`. Returns the matching step, to be stored as the new `lastUsedStep`, or
 * `undefined`. Every candidate is compared in constant time, and all of them always are; a
 * malformed code simply matches none (its length is bounded by the API contract).
 */
export function verifyTotp(
  secret: Uint8Array,
  code: string,
  options: { readonly now: Date; readonly lastUsedStep?: number | undefined },
): number | undefined {
  checkedSecret(secret, 'verifyTotp');
  if (typeof code !== 'string') throw new TypeError('verifyTotp: code must be a string');
  const current = totpStep(options.now);
  const steps: number[] = [];
  for (let step = current - TOTP.window; step <= current + TOTP.window; step += 1) steps.push(step);
  const accepted = steps.map(
    (step) =>
      safeEqual(totpCode(secret, step), code) &&
      (options.lastUsedStep === undefined || step > options.lastUsedStep),
  );
  return steps.find((_step, index) => accepted[index]);
}

/** The `otpauth://` URI an authenticator app reads from the enrollment QR code. */
export function totpUri(input: {
  readonly secret: Uint8Array;
  readonly issuer: string;
  readonly account: string;
}): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.account)}`;
  const query = new URLSearchParams({
    secret: base32Encode(checkedSecret(input.secret, 'totpUri')),
    issuer: input.issuer,
    algorithm: 'SHA1',
    digits: String(TOTP.digits),
    period: String(TOTP.periodSeconds),
  });
  // URLSearchParams writes a space as `+`, which authenticator apps show literally ("Vrata+acme").
  return `otpauth://totp/${label}?${query.toString().replaceAll('+', '%20')}`;
}
