// SPDX-License-Identifier: Apache-2.0
// Every cryptographic parameter of Vrata in one place (packages/crypto/AGENTS.md). Changing a
// value here needs the lead maintainer's review and a note in docs/security/cryptography.md.

/** argon2id, ADR-0011 and SEC-AUTH-01: m = 64 MiB, t = 3, p = 1, 16-byte salt, 32-byte tag. */
export const ARGON2 = Object.freeze({
  memoryCostKiB: 65_536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
  version: 0x13,
});

/**
 * Upper bound for a password given to argon2, in UTF-8 bytes. Not a password policy (that is
 * @vrata/domain); it stops a multi-megabyte "password" from tying up a hashing slot.
 */
export const MAX_PASSWORD_BYTES = 4_096;

/** Random tokens: 32 bytes by default, never fewer than 16 (≥ 80 bits required, 128 kept). */
export const TOKEN_BYTES = Object.freeze({ default: 32, min: 16, max: 1_024 });

/** Envelope format v1 (docs/security/cryptography.md#envelope-encryption-format). */
export const ENVELOPE = Object.freeze({
  version: 1,
  kekIdLength: 16,
  keyLength: 32,
  ivLength: 12,
  tagLength: 16,
});
