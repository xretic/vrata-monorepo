// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { CryptoInputError } from './errors.js';
import { randomToken } from './random.js';

describe('randomToken', () => {
  it('SEC-AUTH-06: returns 256 random bits as base64url by default', () => {
    const token = randomToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(randomToken()).not.toBe(token);
  });

  it('honours the requested size', () => {
    expect(Buffer.from(randomToken(16), 'base64url')).toHaveLength(16);
  });

  it.each([15, 1025, 16.5, Number.NaN])('refuses %s bytes', (bytes) => {
    expect(() => randomToken(bytes)).toThrow(CryptoInputError);
  });
});
