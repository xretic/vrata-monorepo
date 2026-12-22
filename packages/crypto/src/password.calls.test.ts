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
  it('passes a complete argon2id PHC string to argon2, up to the limits for stored ones', async () => {
    for (const params of ['m=65536,t=3,p=1', 'm=19456,t=2,p=1', 'm=131072,t=10,p=4']) {
      expect(await verifyPassword(phc(params), 'pw')).toBe(true);
    }
    expect(verify).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['empty password', phc('m=65536,t=3,p=1'), ''],
    ['oversized password', phc('m=65536,t=3,p=1'), 'a'.repeat(MAX_PASSWORD_BYTES + 1)],
    // Whoever can write to the database must not choose what a sign-in costs.
    ['too much memory', phc('m=131073,t=3,p=1'), 'pw'],
    ['too many passes', phc('m=65536,t=11,p=1'), 'pw'],
    ['too many threads', phc('m=65536,t=3,p=5'), 'pw'],
    ['leading text', `x${phc('m=65536,t=3,p=1')}`, 'pw'],
    ['trailing text', `${phc('m=65536,t=3,p=1')}!`, 'pw'],
  ])('returns false without hashing for %s', async (_name, stored, password) => {
    expect(await verifyPassword(stored, password)).toBe(false);
    expect(verify).not.toHaveBeenCalled();
  });
});
