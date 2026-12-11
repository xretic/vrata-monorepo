// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CryptoInputError } from './errors.js';
import { safeEqual, sha256 } from './hash.js';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

describe('sha256', () => {
  it('matches the FIPS 180-2 test vector for "abc", as text and as bytes', () => {
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

    expect(hex(sha256('abc'))).toBe(expected);
    expect(hex(sha256(new Uint8Array([0x61, 0x62, 0x63])))).toBe(expected);
  });

  it('refuses anything but a string or bytes', () => {
    expect(() => sha256(42 as unknown as string)).toThrow(CryptoInputError);
  });
});

describe('safeEqual', () => {
  it('is true exactly when the values are equal (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), fc.string({ unit: 'grapheme' }), (a, b) => {
        expect(safeEqual(a, b)).toBe(a === b);
        expect(safeEqual(a, a)).toBe(true);
      }),
    );
  });

  it('compares values of different lengths and types without throwing', () => {
    expect(safeEqual('short', 'a much longer value')).toBe(false);
    expect(safeEqual('abc', new Uint8Array([0x61, 0x62, 0x63]))).toBe(true);
  });

  it('refuses strings with lone surrogates, which UTF-8 would turn into one U+FFFD', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (value) => {
        if (value.isWellFormed()) expect(safeEqual(value, value)).toBe(true);
        else expect(() => safeEqual(value, value)).toThrow(CryptoInputError);
      }),
    );
    expect(() => safeEqual('\uD800', '\uDC00')).toThrow(CryptoInputError);
    expect(() => sha256('a\uD800')).toThrow(CryptoInputError);
  });

  it('refuses anything but strings or bytes on either side', () => {
    expect(() => safeEqual(undefined as unknown as string, 'x')).toThrow(CryptoInputError);
    expect(() => safeEqual('x', null as unknown as string)).toThrow(CryptoInputError);
  });
});
