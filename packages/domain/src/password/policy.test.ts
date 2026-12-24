// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createBlocklist, parseBlocklist } from './blocklist.js';
import {
  MAX_PASSWORD_LENGTH,
  checkNewPassword,
  normalizePassword,
  passwordLength,
  passwordPolicyFor,
  type PasswordPolicy,
} from './policy.js';

const singleFactor: PasswordPolicy = { minLength: 15, maxLength: 128 };
const empty = createBlocklist([]);
const blocklist = parseBlocklist('correcthorsebatterystaple\npassword1234567890\n');

describe('passwordPolicyFor', () => {
  it('SEC-AUTH-02: defaults to 15 characters minimum, 128 maximum', () => {
    expect(passwordPolicyFor({ mfaRequired: false })).toEqual({
      ok: true,
      policy: { minLength: 15, maxLength: 128 },
    });
    expect(passwordPolicyFor({ mfaRequired: true })).toEqual({
      ok: true,
      policy: { minLength: 15, maxLength: 128 },
    });
  });

  it('SEC-AUTH-02: allows a minimum of 8 to 14 only when MFA is required', () => {
    for (const minLength of [8, 14]) {
      expect(passwordPolicyFor({ mfaRequired: true, minLength })).toEqual({
        ok: true,
        policy: { minLength, maxLength: 128 },
      });
      expect(passwordPolicyFor({ mfaRequired: false, minLength })).toEqual({
        ok: false,
        reason: 'min_length_below_floor',
      });
    }
  });

  it('allows raising the minimum up to the maximum', () => {
    expect(passwordPolicyFor({ mfaRequired: false, minLength: 128 })).toEqual({
      ok: true,
      policy: { minLength: 128, maxLength: 128 },
    });
  });

  it.each([7, 0, -1, 129, 15.5, Number.NaN])('refuses a minimum of %s', (minLength) => {
    for (const mfaRequired of [true, false]) {
      expect(passwordPolicyFor({ mfaRequired, minLength })).toEqual({
        ok: false,
        reason: 'min_length_out_of_range',
      });
    }
  });
});

describe('normalizePassword / passwordLength', () => {
  it('SEC-AUTH-02: applies NFKC, so compatibility forms compare equal', () => {
    // Full-width letters, a ligature and a composed vs decomposed é.
    expect(normalizePassword('ｐａｓｓ')).toBe('pass');
    expect(normalizePassword('ﬁle')).toBe('file');
    expect(normalizePassword('é')).toBe('é');
  });

  it('counts code points, not UTF-16 units', () => {
    expect(passwordLength('🔑🔑')).toBe(2);
    expect(passwordLength('abc')).toBe(3);
    expect(passwordLength('')).toBe(0);
  });

  it('normalising twice changes nothing', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (raw) => {
        const once = normalizePassword(raw);
        expect(normalizePassword(once)).toBe(once);
      }),
    );
  });
});

describe('checkNewPassword', () => {
  it('SEC-AUTH-02: accepts any Unicode password within the length limits (no composition rules)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', minLength: 15, maxLength: 40 }), (raw) => {
        const normalized = normalizePassword(raw);
        const length = passwordLength(normalized);
        fc.pre(length >= 15 && length <= MAX_PASSWORD_LENGTH);
        expect(checkNewPassword(raw, singleFactor, empty)).toEqual({ ok: true, normalized });
      }),
    );
  });

  it('SEC-AUTH-02: rejects passwords shorter than the minimum', () => {
    expect(checkNewPassword('a'.repeat(14), singleFactor, empty)).toEqual({
      ok: false,
      reason: 'too_short',
    });
    expect(checkNewPassword('a'.repeat(15), singleFactor, empty)).toEqual({
      ok: true,
      normalized: 'a'.repeat(15),
    });
  });

  it('SEC-AUTH-05: rejects more than 128 characters after normalisation', () => {
    expect(checkNewPassword('a'.repeat(128), singleFactor, empty).ok).toBe(true);
    expect(checkNewPassword('a'.repeat(129), singleFactor, empty)).toEqual({
      ok: false,
      reason: 'too_long',
    });
    // 'ﬃ' is one character before NFKC and three after.
    expect(checkNewPassword('ﬃ'.repeat(43), singleFactor, empty)).toEqual({
      ok: false,
      reason: 'too_long',
    });
  });

  it('measures length after normalisation, in code points', () => {
    const policy: PasswordPolicy = { minLength: 8, maxLength: 128 };
    // 8 emoji are 16 UTF-16 units but 8 characters.
    expect(checkNewPassword('🔑'.repeat(8), policy, empty).ok).toBe(true);
    expect(checkNewPassword('🔑'.repeat(7), policy, empty)).toEqual({
      ok: false,
      reason: 'too_short',
    });
  });

  it('SEC-AUTH-02: rejects blocklisted passwords regardless of case and compatibility form', () => {
    for (const raw of [
      'correcthorsebatterystaple',
      'CorrectHorseBatteryStaple',
      'ｃｏｒｒｅｃｔｈｏｒｓｅｂａｔｔｅｒｙｓｔａｐｌｅ',
    ]) {
      expect(checkNewPassword(raw, singleFactor, blocklist)).toEqual({
        ok: false,
        reason: 'blocklisted',
      });
    }
    expect(checkNewPassword('correcthorsebatterystaplf', singleFactor, blocklist).ok).toBe(true);
  });

  it('reports length before the blocklist', () => {
    const shortList = parseBlocklist('short');
    const policy: PasswordPolicy = { minLength: 8, maxLength: 128 };
    expect(checkNewPassword('short', policy, shortList)).toEqual({
      ok: false,
      reason: 'too_short',
    });
  });
});
