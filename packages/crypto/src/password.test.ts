// SPDX-License-Identifier: Apache-2.0
import { argon2i, argon2id, hash } from 'argon2';
import { describe, expect, it } from 'vitest';
import { MAX_PASSWORD_BYTES } from './params.js';
import { hashPassword, needsRehash, verifyPassword } from './password.js';
import { randomToken } from './random.js';

// Generated at runtime; never a real password (tests rules).
const password = `pw-${randomToken(16)}`;

describe('hashPassword / verifyPassword', () => {
  it('SEC-AUTH-01: produces an argon2id PHC string with m=64 MiB, t=3, p=1', async () => {
    const phc = await hashPassword(password);
    expect(phc).toMatch(
      /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(needsRehash(phc)).toBe(false);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const phc = await hashPassword(password);
    expect(await verifyPassword(phc, password)).toBe(true);
    expect(await verifyPassword(phc, `${password}x`)).toBe(false);
  });

  it('uses a fresh salt for every hash', async () => {
    expect(await hashPassword(password)).not.toBe(await hashPassword(password));
  });

  it('accepts passwords up to the byte limit and counts UTF-8 bytes', async () => {
    const max = 'a'.repeat(MAX_PASSWORD_BYTES);
    expect(await verifyPassword(await hashPassword(max), max)).toBe(true);
    await expect(hashPassword('é'.repeat(MAX_PASSWORD_BYTES / 2 + 1))).rejects.toThrow(
      new RangeError('hashPassword: password must be 1 to 4096 UTF-8 bytes'),
    );
  });

  it('refuses to hash an empty, oversized or non-string password', async () => {
    await expect(hashPassword('')).rejects.toThrow(RangeError);
    await expect(hashPassword('a'.repeat(MAX_PASSWORD_BYTES + 1))).rejects.toThrow(RangeError);
    await expect(hashPassword(1 as unknown as string)).rejects.toThrow(
      new TypeError('hashPassword: password must be a string'),
    );
  });

  it('returns false for an empty or oversized password without hashing', async () => {
    const phc = await hashPassword(password);
    expect(await verifyPassword(phc, '')).toBe(false);
    expect(await verifyPassword(phc, 'a'.repeat(MAX_PASSWORD_BYTES + 1))).toBe(false);
  });

  it('returns false for a stored value that is not argon2id', async () => {
    const legacy = await hash(password, { type: argon2i });
    expect(await verifyPassword(legacy, password)).toBe(false);
    expect(await verifyPassword('', password)).toBe(false);
    expect(await verifyPassword('plain-text-password', password)).toBe(false);
  });

  it('returns false when the reference implementation rejects a well-formed string', async () => {
    // Matches the pattern, but a 1-byte salt is below argon2's minimum.
    expect(await verifyPassword('$argon2id$v=19$m=65536,t=3,p=1$AA$AAAA', password)).toBe(false);
  });

  it('refuses non-string arguments', async () => {
    await expect(verifyPassword(1 as unknown as string, password)).rejects.toThrow(
      new TypeError('verifyPassword: phc must be a string'),
    );
    await expect(verifyPassword('x', 1 as unknown as string)).rejects.toThrow(
      new TypeError('verifyPassword: password must be a string'),
    );
  });
});

describe('needsRehash', () => {
  const base = {
    type: argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
    hashLength: 32,
  } as const;

  it.each([
    ['memory', { memoryCost: 19_456 }],
    ['time', { timeCost: 2 }],
    ['parallelism', { parallelism: 4 }],
    ['tag length', { hashLength: 16 }],
    ['version', { version: 0x10 }],
  ])('SEC-AUTH-01: is true when %s differs', async (_name, change) => {
    expect(needsRehash(await hash(password, { ...base, ...change }))).toBe(true);
  });

  it('is true for a different salt length', async () => {
    const phc = await hash(password, { ...base, salt: Buffer.alloc(32, 1) });
    expect(needsRehash(phc)).toBe(true);
  });

  it('is true for anything that is not an argon2id PHC string', async () => {
    expect(needsRehash(await hash(password, { type: argon2i }))).toBe(true);
    expect(needsRehash('')).toBe(true);
  });

  it('only accepts a complete PHC string, without leading or trailing text', async () => {
    const phc = await hashPassword(password);
    expect(needsRehash(`x${phc}`)).toBe(true);
    expect(needsRehash(`${phc}!`)).toBe(true);
    expect(needsRehash(`${phc}\n`)).toBe(true);
  });

  it('refuses a non-string', () => {
    expect(() => needsRehash(undefined as unknown as string)).toThrow(
      new TypeError('needsRehash: phc must be a string'),
    );
  });
});
