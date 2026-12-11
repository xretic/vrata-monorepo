// SPDX-License-Identifier: Apache-2.0
// Every cost and size constant of the package. Changing one needs the lead maintainer's review and a note in
// docs/security/cryptography.md (AGENTS.md of this package).

/** argon2id parameters for new hashes (ADR-0011, SEC-AUTH-01): m=64 MiB, t=3, p=1. */
export const ARGON2 = {
  /** PHC `v=19` is Argon2 version 1.3, the only one Node.js implements. */
  version: 19,
  memoryKiB: 64 * 1024,
  passes: 3,
  parallelism: 1,
  saltBytes: 16,
  tagBytes: 32,
} as const;

/**
 * Upper bounds for parameters read from a stored PHC string. A hash outside them is refused
 * instead of computed: someone with write access to the database must not be able to make a
 * login allocate gigabytes or run for minutes. maxMemoryKiB times the idp's hashing
 * concurrency (SEC-AUTH-05) must fit the idp container (compose `mem_limit`).
 */
export const ARGON2_LIMITS = {
  maxMemoryKiB: 128 * 1024,
  maxPasses: 10,
  maxParallelism: 4,
  minSaltBytes: 8,
  maxSaltBytes: 64,
  minTagBytes: 16,
  maxTagBytes: 64,
} as const;

/**
 * Passwords are at most 128 code points after NFKC (SEC-AUTH-02, checked in packages/domain
 * before this package is called); 128 code points of 4-byte UTF-8 are 512 bytes. Anything far
 * beyond is misuse, refused before the expensive work. Callers validate first, so user input
 * never reaches this limit.
 */
export const MAX_PASSWORD_BYTES = 1024;

/** Random tokens: 32 bytes (256 bit) by default; never fewer than 16 (SEC-AUTH-06 wants 256). */
export const TOKEN_BYTES = { default: 32, min: 16, max: 1024 } as const;

/** Envelope encryption (docs/security/cryptography.md#envelope-encryption-format). */
export const ENVELOPE = {
  version: 1,
  keyBytes: 32,
  keyIdBytes: 16,
  ivBytes: 12,
  tagBytes: 16,
} as const;
