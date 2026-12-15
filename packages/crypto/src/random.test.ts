// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { randomToken } from './random.js';

describe('randomToken', () => {
  it('returns 32 random bytes as unpadded base64url by default', () => {
    const token = randomToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it.each([16, 17, 64, 1024])('returns %i bytes when asked', (bytes) => {
    expect(Buffer.from(randomToken(bytes), 'base64url')).toHaveLength(bytes);
  });

  it('never repeats', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => randomToken(16)));
    expect(tokens.size).toBe(1000);
  });

  it.each([15, 1025, 0, -1, 16.5, Number.NaN])('SEC-DATA-01: refuses %s bytes', (bytes) => {
    expect(() => randomToken(bytes)).toThrow(
      new RangeError('randomToken: bytes must be an integer from 16 to 1024'),
    );
  });
});
