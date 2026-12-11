// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkPassword,
  createBlocklist,
  normalizePasswordForVerification,
  passwordPolicy,
  type PasswordPolicy,
} from './policy.js';

const policyOf = (realm: Parameters<typeof passwordPolicy>[0]): PasswordPolicy => {
  const result = passwordPolicy(realm);
  if (!result.ok) throw new Error(result.reason);
  return result.policy;
};
const singleFactor = policyOf({ mfaRequired: false });
const blocklist = createBlocklist(['correcthorsebatterystaple', 'password1234567890'].sort());
const none = createBlocklist([]);

describe('passwordPolicy', () => {
  it('SEC-AUTH-02: requires 15 characters by default and allows 128', () => {
    expect(singleFactor).toEqual({ minLength: 15, maxLength: 128 });
  });

  it('SEC-AUTH-02: lets a realm lower the minimum to 8 only when it requires MFA', () => {
    expect(policyOf({ mfaRequired: true, minLength: 8 }).minLength).toBe(8);
    expect(passwordPolicy({ mfaRequired: false, minLength: 8 })).toEqual({
      ok: false,
      reason: 'min_length_requires_mfa',
    });
    expect(policyOf({ mfaRequired: false, minLength: 20 }).minLength).toBe(20);
  });

  it.each([7, 129, 12.5, Number.NaN])('refuses a minimum of %s', (minLength) => {
    expect(passwordPolicy({ mfaRequired: true, minLength })).toEqual({
      ok: false,
      reason: 'min_length_out_of_range',
    });
  });
});

describe('checkPassword', () => {
  it('SEC-AUTH-02: counts code points after NFKC: 14 is too short, 15 and 128 pass, 129 is too long', () => {
    expect(checkPassword('a'.repeat(14), singleFactor, none)).toEqual({
      ok: false,
      reason: 'too_short',
    });
    expect(checkPassword('a'.repeat(15), singleFactor, none).ok).toBe(true);
    expect(checkPassword('a'.repeat(128), singleFactor, none).ok).toBe(true);
    expect(checkPassword('a'.repeat(129), singleFactor, none)).toEqual({
      ok: false,
      reason: 'too_long',
    });
    // 15 emoji are 30 UTF-16 units but 15 characters.
    expect(checkPassword('🔑'.repeat(15), singleFactor, none).ok).toBe(true);
    expect(checkPassword('🔑'.repeat(14), singleFactor, none).ok).toBe(false);
  });

  it('SEC-AUTH-02: returns the NFKC form to hash, so every spelling of a password matches', () => {
    // Full-width letters and the "fi" ligature are compatibility forms.
    const result = checkPassword('ＰＡＳＳ ﬁne words here', singleFactor, none);

    expect(result).toEqual({ ok: true, normalized: 'PASS fine words here' });
    expect(normalizePasswordForVerification('ＰＡＳＳ ﬁne words here')).toBe(
      'PASS fine words here',
    );
  });

  it('SEC-AUTH-02: accepts any well-formed Unicode without composition rules (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', minLength: 15, maxLength: 40 }), (password) => {
        const length = Array.from(password.normalize('NFKC')).length;
        fc.pre(length >= 15 && length <= 128);
        expect(checkPassword(password, singleFactor, none)).toEqual({
          ok: true,
          normalized: password.normalize('NFKC'),
        });
      }),
    );
  });

  it('SEC-AUTH-02: refuses blocklisted passwords whatever their case or compatibility form', () => {
    for (const password of [
      'correcthorsebatterystaple',
      'CorrectHorseBatteryStaple',
      'ｃｏｒｒｅｃｔhorsebatterystaple',
    ]) {
      expect(checkPassword(password, singleFactor, blocklist)).toEqual({
        ok: false,
        reason: 'blocklisted',
      });
    }
  });

  it('refuses a password equal to a context word such as the e-mail address', () => {
    const context = ['', 'Alice.Example@Mail.Test'];

    expect(checkPassword('alice.example@mail.test', singleFactor, none, context)).toEqual({
      ok: false,
      reason: 'matches_context',
    });
    expect(checkPassword('alice.example@mail.test!', singleFactor, none, context).ok).toBe(true);
  });

  it('refuses a lone surrogate, which cannot be hashed faithfully', () => {
    const password = `${'a'.repeat(15)}\uD800`;

    expect(checkPassword(password, singleFactor, none)).toEqual({
      ok: false,
      reason: 'not_well_formed',
    });
    expect(normalizePasswordForVerification(password)).toBeUndefined();
  });

  it('does not apply the policy at sign-in, only the hard maximum', () => {
    expect(normalizePasswordForVerification('short')).toBe('short');
    expect(normalizePasswordForVerification('a'.repeat(129))).toBeUndefined();
  });
});

describe('createBlocklist', () => {
  it('SEC-AUTH-02: looks up 100 000 entries in under 1 ms', () => {
    const entries = Array.from(
      { length: 100_000 },
      (_, index) => `pw${String(index).padStart(6, '0')}`,
    );
    const big = createBlocklist(entries);
    const start = performance.now();
    for (let index = 0; index < 1_000; index += 1)
      big.has(`pw${String(index * 97).padStart(6, '0')}`);
    const perLookup = (performance.now() - start) / 1_000;

    expect(big.size).toBe(100_000);
    expect(big.has('pw099999')).toBe(true);
    expect(big.has('pw100000')).toBe(false);
    expect(big.has('a')).toBe(false);
    expect(perLookup).toBeLessThan(1);
  });

  it.each([
    ['an unsorted list', ['b', 'a']],
    ['a repeated entry', ['a', 'a']],
    ['an upper-case entry', ['A']],
    ['a non-NFKC entry', ['ﬁ']],
    ['an empty entry', ['']],
  ])('refuses %s', (_label, entries) => {
    expect(() => createBlocklist(entries)).toThrow();
  });
});
