// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hmacSha256, safeEqual, sha256 } from './hash.js';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

describe('sha256', () => {
	it('matches the FIPS 180-2 test vector', () => {
		expect(hex(sha256('abc'))).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
		);
	});

	it('hashes strings as UTF-8 and bytes as given', () => {
		expect(hex(sha256('é'))).toBe(hex(sha256(new Uint8Array([0xc3, 0xa9]))));
		expect(sha256(new Uint8Array())).toHaveLength(32);
	});

	it('refuses other input types', () => {
		expect(() => sha256(42 as unknown as string)).toThrow(
			new TypeError('sha256: input must be a string or Uint8Array'),
		);
	});
});

describe('hmacSha256', () => {
	it('matches the RFC 4231 test vector 2', () => {
		expect(hex(hmacSha256('Jefe', 'what do ya want for nothing?'))).toBe(
			'5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
		);
	});

	it('refuses other input types', () => {
		expect(() => hmacSha256(42 as unknown as string, 'x')).toThrow(TypeError);
		expect(() => hmacSha256('x', 42 as unknown as string)).toThrow(TypeError);
	});
});

describe('safeEqual', () => {
	it('is true exactly when the inputs are equal', () => {
		fc.assert(
			fc.property(fc.string(), fc.string(), (a, b) => {
				expect(safeEqual(a, a)).toBe(true);
				expect(safeEqual(a, b)).toBe(a === b);
			}),
		);
	});

	it('compares bytes and strings by content, inputs of different length included', () => {
		expect(safeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
		expect(safeEqual('abc', new Uint8Array([0x61, 0x62, 0x63]))).toBe(true);
		expect(safeEqual('short', 'a much longer value')).toBe(false);
		expect(safeEqual('', '')).toBe(true);
	});

	it('refuses other input types on either side', () => {
		expect(() => safeEqual(null as unknown as string, 'x')).toThrow(
			new TypeError('safeEqual: input must be a string or Uint8Array'),
		);
		expect(() => safeEqual('x', 1 as unknown as string)).toThrow(
			new TypeError('safeEqual: input must be a string or Uint8Array'),
		);
	});
});
