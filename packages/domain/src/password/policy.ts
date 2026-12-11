// SPDX-License-Identifier: Apache-2.0
// Password policy (SEC-AUTH-02, NIST SP 800-63B-4): NFKC normalisation, length in code points,
// 15 minimum when the password is the only factor (a realm may lower it to 8 only when MFA is
// required), 128 maximum, every Unicode character accepted, no composition rules, a blocklist
// of common and breached passwords, no expiry. Pure: the blocklist is passed in (the idp loads
// it at start-up), nothing here reads a file.

/** Code points after NFKC (SEC-AUTH-02, SEC-AUTH-05). */
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_MIN_LENGTH_SINGLE_FACTOR = 15;
export const PASSWORD_MIN_LENGTH_WITH_MFA = 8;

export interface PasswordPolicy {
  readonly minLength: number;
  readonly maxLength: number;
}

export type PolicyResult =
  | { readonly ok: true; readonly policy: PasswordPolicy }
  | { readonly ok: false; readonly reason: 'min_length_requires_mfa' | 'min_length_out_of_range' };

/**
 * The policy for a realm. `minLength` defaults to 15; values below 15 are allowed only when
 * the realm requires MFA, and never below 8 or above the maximum.
 */
export function passwordPolicy(realm: {
  readonly mfaRequired: boolean;
  readonly minLength?: number;
}): PolicyResult {
  const minLength = realm.minLength ?? PASSWORD_MIN_LENGTH_SINGLE_FACTOR;
  if (
    !Number.isInteger(minLength) ||
    minLength < PASSWORD_MIN_LENGTH_WITH_MFA ||
    minLength > PASSWORD_MAX_LENGTH
  ) {
    return { ok: false, reason: 'min_length_out_of_range' };
  }
  if (minLength < PASSWORD_MIN_LENGTH_SINGLE_FACTOR && !realm.mfaRequired) {
    return { ok: false, reason: 'min_length_requires_mfa' };
  }
  return { ok: true, policy: { minLength, maxLength: PASSWORD_MAX_LENGTH } };
}

/** Lower-cased NFKC passwords that are refused (common and breached ones). */
export interface Blocklist {
  has(normalizedLowerCase: string): boolean;
  readonly size: number;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Length in code points, not UTF-16 units (an emoji is one) and not graphemes: SEC-AUTH-02 and
 * the byte backstop in packages/crypto both count code points.
 */
function codePoints(value: string): number {
  return Array.from(value).length;
}

/**
 * Builds a blocklist from entries that are already NFKC, lower case, unique and sorted by
 * UTF-16 code unit (`Array.prototype.sort()` order). Throws if they are not: a wrongly built
 * list would silently miss entries.
 */
export function createBlocklist(entries: readonly string[]): Blocklist {
  const list = [...entries];
  list.forEach((entry, index) => {
    const previous = list[index - 1];
    if (entry !== entry.normalize('NFKC').toLowerCase() || entry === '') {
      throw new Error(`blocklist entry ${String(index)} is not normalised`);
    }
    if (previous !== undefined && compare(previous, entry) >= 0) {
      throw new Error(`blocklist entry ${String(index)} is not sorted or repeats`);
    }
  });
  // The sorted file format keeps the list reviewable; lookups use a Set (O(1)).
  const set = new Set(list);
  return { size: set.size, has: (value: string) => set.has(value) };
}

export type PasswordRejection =
  'not_well_formed' | 'too_short' | 'too_long' | 'blocklisted' | 'matches_context';

export type PasswordCheck =
  | {
      readonly ok: true;
      /** What to hash and store: the NFKC form, so every spelling of it verifies. */
      readonly normalized: string;
    }
  | { readonly ok: false; readonly reason: PasswordRejection };

/**
 * Checks a new password (registration, reset, change). `context` holds words an attacker would
 * try first for this account, such as the e-mail address, its local part, the user name and
 * the realm name; a password equal to one of them (ignoring case) is refused.
 */
export function checkPassword(
  password: string,
  policy: PasswordPolicy,
  blocklist: Blocklist,
  context: readonly string[] = [],
): PasswordCheck {
  // A lone surrogate cannot be encoded: every one would hash like U+FFFD.
  if (!password.isWellFormed()) return { ok: false, reason: 'not_well_formed' };
  const normalized = password.normalize('NFKC');
  // Code points, not UTF-16 units: an emoji counts as one character, as users expect.
  const length = codePoints(normalized);
  if (length < policy.minLength) return { ok: false, reason: 'too_short' };
  if (length > policy.maxLength) return { ok: false, reason: 'too_long' };
  const folded = normalized.toLowerCase();
  if (blocklist.has(folded)) return { ok: false, reason: 'blocklisted' };
  if (context.some((word) => word !== '' && word.normalize('NFKC').toLowerCase() === folded)) {
    return { ok: false, reason: 'matches_context' };
  }
  return { ok: true, normalized };
}

/**
 * Normalises a password typed at sign-in the same way, so the hash of the NFKC form matches.
 * No policy checks: a password that was valid when it was set must keep working.
 */
export function normalizePasswordForVerification(password: string): string | undefined {
  if (!password.isWellFormed()) return undefined;
  const normalized = password.normalize('NFKC');
  return codePoints(normalized) > PASSWORD_MAX_LENGTH ? undefined : normalized;
}
