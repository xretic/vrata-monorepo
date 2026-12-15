// SPDX-License-Identifier: Apache-2.0
// Password policy, NIST SP 800-63B-4 (SEC-AUTH-02, SEC-AUTH-05): length only, no composition
// rules, all Unicode accepted after NFKC normalisation, blocklist check, no expiry.

import type { PasswordBlocklist } from './blocklist.js';

/** Minimum when the password is the only factor. */
export const SINGLE_FACTOR_MIN_LENGTH = 15;
/** Lowest minimum a realm may choose, and only when it requires MFA. */
export const MFA_MIN_LENGTH_FLOOR = 8;
/** Longest password accepted, in code points after normalisation (SEC-AUTH-05). */
export const MAX_PASSWORD_LENGTH = 128;

export interface RealmPasswordSettings {
  /** True when the realm requires a second factor for every user. */
  readonly mfaRequired: boolean;
  /** Minimum the realm asked for; defaults to 15. */
  readonly minLength?: number;
}

export interface PasswordPolicy {
  readonly minLength: number;
  readonly maxLength: number;
}

export type PolicyResult =
  | { readonly ok: true; readonly policy: PasswordPolicy }
  | {
      readonly ok: false;
      readonly reason: 'min_length_below_floor' | 'min_length_out_of_range';
    };

/**
 * The effective policy for a realm. A realm may lower the minimum below 15 only when MFA is
 * required, and never below 8; it may raise it up to the maximum.
 */
export function passwordPolicyFor(settings: RealmPasswordSettings): PolicyResult {
  const minLength = settings.minLength ?? SINGLE_FACTOR_MIN_LENGTH;
  if (
    !Number.isInteger(minLength) ||
    minLength < MFA_MIN_LENGTH_FLOOR ||
    minLength > MAX_PASSWORD_LENGTH
  ) {
    return { ok: false, reason: 'min_length_out_of_range' };
  }
  if (!settings.mfaRequired && minLength < SINGLE_FACTOR_MIN_LENGTH) {
    return { ok: false, reason: 'min_length_below_floor' };
  }
  return { ok: true, policy: { minLength, maxLength: MAX_PASSWORD_LENGTH } };
}

/** NFKC normalisation: the form that is checked, hashed and later verified. */
export function normalizePassword(raw: string): string {
  return raw.normalize('NFKC');
}

/** Length in Unicode code points (NIST counts characters, not UTF-16 units or bytes). */
export function passwordLength(normalized: string): number {
  return Array.from(normalized).length;
}

export type PasswordCheck =
  | { readonly ok: true; readonly normalized: string }
  | { readonly ok: false; readonly reason: 'too_short' | 'too_long' | 'blocklisted' };

/**
 * Checks a new password. On success returns the normalised form, which is what must be hashed
 * (and what login must normalise to before verifying).
 */
export function checkNewPassword(
  raw: string,
  policy: PasswordPolicy,
  blocklist: PasswordBlocklist,
): PasswordCheck {
  const normalized = normalizePassword(raw);
  const length = passwordLength(normalized);
  if (length > policy.maxLength) return { ok: false, reason: 'too_long' };
  if (length < policy.minLength) return { ok: false, reason: 'too_short' };
  if (blocklist.has(normalized)) return { ok: false, reason: 'blocklisted' };
  return { ok: true, normalized };
}
