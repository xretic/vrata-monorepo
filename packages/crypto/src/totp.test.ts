// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  base32Encode,
  generateTotpSecret,
  totpCode,
  totpStep,
  totpUri,
  verifyTotp,
} from './totp.js';

// RFC 6238 Appendix B, SHA-1 seed; the expected values are the last 6 of the 8 printed digits.
const RFC_SECRET = new TextEncoder().encode('12345678901234567890');
const at = (seconds: number) => new Date(seconds * 1000);

describe('base32Encode', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('RFC 4648 vector %j', (input, expected) => {
    expect(base32Encode(new TextEncoder().encode(input))).toBe(expected);
  });
});

describe('totpCode', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('RFC 6238 vector T=%i', (seconds, expected) => {
    expect(totpCode(RFC_SECRET, totpStep(at(seconds)))).toBe(expected);
  });

  it('refuses secrets under 16 bytes and bad steps; step 0 and 16-byte secrets are fine', () => {
    expect(() => totpCode(new Uint8Array(15), 1)).toThrow(
      'totpCode: secret must be a Uint8Array of at least 16 bytes',
    );
    expect(() => verifyTotp(new Uint8Array(15), '000000', { now: at(0) })).toThrow(
      'verifyTotp: secret',
    );
    expect(() => totpUri({ secret: new Uint8Array(15), issuer: 'i', account: 'a' })).toThrow(
      'totpUri: secret',
    );
    expect(() => totpCode('x'.repeat(20) as unknown as Uint8Array, 1)).toThrow(TypeError);
    expect(totpCode(new Uint8Array(16), 1)).toMatch(/^\d{6}$/);
    expect(totpCode(RFC_SECRET, 0)).toMatch(/^\d{6}$/);
    for (const step of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => totpCode(RFC_SECRET, step)).toThrow('totpCode: bad step');
    }
  });
});

describe('verifyTotp', () => {
  const now = at(1111111111);
  const step = totpStep(now);

  it('accepts the current step and one step either side, returning the step', () => {
    for (const offset of [-1, 0, 1]) {
      expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + offset), { now })).toBe(
        step + offset,
      );
    }
  });

  it('refuses codes two steps away, malformed codes and other secrets', () => {
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), { now })).toBeUndefined();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 2), { now })).toBeUndefined();
    expect(() => verifyTotp(RFC_SECRET, 50471 as unknown as string, { now })).toThrow(
      'verifyTotp: code must be a string',
    );
    for (const code of ['', '12345', '1234567', 'abcdef', ' 050471', '０５０４７１', '050471 ']) {
      expect(verifyTotp(RFC_SECRET, code, { now })).toBeUndefined();
    }
    expect(verifyTotp(generateTotpSecret(), totpCode(RFC_SECRET, step), { now })).toBeUndefined();
  });

  it('SEC-AUTH-08: a code of a step at or before lastUsedStep is a replay', () => {
    const code = totpCode(RFC_SECRET, step);
    expect(verifyTotp(RFC_SECRET, code, { now, lastUsedStep: step })).toBeUndefined();
    expect(verifyTotp(RFC_SECRET, code, { now, lastUsedStep: step + 1 })).toBeUndefined();
    expect(verifyTotp(RFC_SECRET, code, { now, lastUsedStep: step - 1 })).toBe(step);
    expect(
      verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), { now, lastUsedStep: step - 1 }),
    ).toBeUndefined();
  });
});

describe('generateTotpSecret and totpUri', () => {
  it('makes distinct 160-bit secrets', () => {
    const a = generateTotpSecret();
    expect(a).toHaveLength(20);
    expect(base32Encode(a)).not.toBe(base32Encode(generateTotpSecret()));
  });

  it('builds the otpauth URI apps understand', () => {
    const uri = new URL(
      totpUri({ secret: RFC_SECRET, issuer: 'Vrata system', account: 'ada@example.test' }),
    );
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.host).toBe('totp');
    expect(decodeURIComponent(uri.pathname)).toBe('/Vrata system:ada@example.test');
    expect(Object.fromEntries(uri.searchParams)).toEqual({
      secret: base32Encode(RFC_SECRET),
      issuer: 'Vrata system',
      algorithm: 'SHA1',
      digits: '6',
      period: '30',
    });
  });

  it('encodes a space as %20: apps show a `+` in the issuer as it is', () => {
    const uri = totpUri({ secret: RFC_SECRET, issuer: 'Vrata acme', account: 'a+b@example.test' });
    expect(uri).toContain('issuer=Vrata%20acme');
    expect(uri).toContain('otpauth://totp/Vrata%20acme:a%2Bb%40example.test?');
    expect(uri).not.toContain('+');
  });
});
