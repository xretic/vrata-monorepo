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
 * The most a stored hash may ask for. The parameters come from the database: without a limit,
 * somebody who can write there could make one sign-in allocate gigabytes.
 */
export const ARGON2_STORED_LIMITS = Object.freeze({
	memoryCostKiB: 131_072,
	timeCost: 10,
	parallelism: 4,
});

/**
 * Upper bound for a password given to argon2, in UTF-8 bytes. Not a password policy (that is
 * @vrata/domain); it stops a multi-megabyte "password" from tying up a hashing slot.
 */
export const MAX_PASSWORD_BYTES = 4_096;

/** Random tokens: 32 bytes by default, never fewer than 16 (≥ 80 bits required, 128 kept). */
export const TOKEN_BYTES = Object.freeze({ default: 32, min: 16, max: 1_024 });

/**
 * Proof of work for sign-in and other public forms under attack (SEC-AUTH-04), the scheme of ALTCHA. On
 * average half of `maxNumber` hashes: 0.7 s in Chrome on a desktop (measured), a few seconds on a phone.
 */
export const PROOF_OF_WORK = Object.freeze({
	maxNumber: 300_000,
	saltBytes: 16,
	lifetimeSeconds: 300,
	/** Characters; shorter key material is a configuration error. */
	minKeyLength: 32,
});

/** Envelope format v1 (docs/security/cryptography.md#envelope-encryption-format). */
export const ENVELOPE = Object.freeze({
	version: 1,
	kekIdLength: 16,
	keyLength: 32,
	ivLength: 12,
	tagLength: 16,
});

/**
 * JWS signing keys (SEC-PROT-08, docs/security/cryptography.md#signing-key-lifecycle): RS256 with
 * a 3072-bit modulus (beyond NIST's 2030 horizon for 2048) and ES256 on P-256. Keys rotate every
 * 90 days.
 */
export const SIGNING_KEYS = Object.freeze({
	algorithms: Object.freeze(['RS256', 'ES256'] as const),
	rsaModulusBits: 3_072,
	rsaPublicExponent: 0x10001,
	ecCurve: 'P-256',
});

/** TOTP (RFC 6238) as every authenticator app supports it; docs/architecture/mfa.md. */
export const TOTP = Object.freeze({
	/** 160-bit secret, the RFC 4226 recommendation for HMAC-SHA-1. */
	secretBytes: 20,
	digits: 6,
	periodSeconds: 30,
	/** Accepted steps around the current one: clock drift of up to one period either way. */
	window: 1,
});
