// SPDX-License-Identifier: Apache-2.0
// Which inputs reach argon2 at all: rejected inputs must not cost a hash, and only complete
// argon2id PHC strings are handed to the reference implementation.

import type * as argon2 from 'argon2';
import { verify } from 'argon2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_PASSWORD_BYTES } from './params.js';
import { verifyPassword } from './password.js';

vi.mock('argon2', async (importOriginal) => ({
  ...(await importOriginal<typeof argon2>()),
  verify: vi.fn(() => Promise.resolve(true)),
}));

const salt = 'c2FsdHNhbHRzYWx0c2FsdA';
const tag = 'dGFndGFndGFndGFndGFndGFndGFndGFndGFndGFndGE';
const phc = (params: string) => `$argon2id$v=19$${params}$${salt}$${tag}`;

afterEach(() => {
  vi.mocked(verify).mockClear();
});

describe('verifyPassword argon2 calls', () => {
  it('passes a complete argon2id PHC string to argon2, whatever the cost parameters', async () => {
    for (const params of ['m=65536,t=3,p=1', 'm=19456,t=12,p=16']) {
      expect(await verifyPassword(phc(params), 'pw')).toBe(true);
    }
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['empty password', phc('m=65536,t=3,p=1'), ''],
    ['oversized password', phc('m=65536,t=3,p=1'), 'a'.repeat(MAX_PASSWORD_BYTES + 1)],
    ['leading text', `x${phc('m=65536,t=3,p=1')}`, 'pw'],
    ['trailing text', `${phc('m=65536,t=3,p=1')}!`, 'pw'],
  ])('returns false without hashing for %s', async (_name, stored, password) => {
    expect(await verifyPassword(stored, password)).toBe(false);
    expect(verify).not.toHaveBeenCalled();
  });
});
