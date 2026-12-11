// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CryptoInputError } from './errors.js';
import { hashPassword, needsRehash, verifyPassword } from './password.js';

const b64 = (length: number, fill = 1) =>
  Buffer.alloc(length, fill).toString('base64').replace(/=+$/, '');
const phc = ({ m = 65536, t = 3, p = 1, salt = b64(16), tag = b64(32) } = {}) =>
  `$argon2id$v=19$m=${String(m)},t=${String(t)},p=${String(p)}$${salt}$${tag}`;

describe('hashPassword / verifyPassword', () => {
  it('SEC-AUTH-01: stores argon2id m=64 MiB, t=3, p=1 with a 16-byte salt and a 32-byte tag', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(needsRehash(hash)).toBe(false);
  });

  it('SEC-AUTH-01: verifies the right password and rejects any other (property)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: 'grapheme', minLength: 1, maxLength: 64 }),
        fc.string({ unit: 'grapheme', minLength: 1, maxLength: 64 }),
        async (password, other) => {
          const hash = await hashPassword(password);
          expect(await verifyPassword(hash, password)).toBe(true);
          expect(await verifyPassword(hash, other)).toBe(other === password);
        },
      ),
      { numRuns: 5 },
    );
  });

  it('uses a fresh salt for every hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it('SEC-AUTH-01: verifies the argon2id known-answer hash of the reference implementation', async () => {
    // phc-winner-argon2 src/test.c (Argon2 1.3, argon2id): password "password", salt "somesalt".
    const reference =
      '$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc';

    expect(await verifyPassword(reference, 'password')).toBe(true);
    expect(await verifyPassword(reference, 'passwore')).toBe(false);
    expect(needsRehash(reference)).toBe(true);
  });

  it('refuses a password with a lone surrogate, which would match every other one', async () => {
    await expect(hashPassword('pw\uD800')).rejects.toThrow(CryptoInputError);
    await expect(verifyPassword(phc(), 'pw\uDFFF')).rejects.toThrow(CryptoInputError);
  });

  it.each([
    ['an empty password', ''],
    ['a password above 1024 bytes', 'ä'.repeat(513)],
    ['a non-string password', 42 as unknown as string],
  ])('refuses %s before hashing', async (_label, password) => {
    await expect(hashPassword(password)).rejects.toThrow(CryptoInputError);
    await expect(verifyPassword(phc(), password)).rejects.toThrow(CryptoInputError);
  });
});

describe('stored hash parsing', () => {
  it.each([
    ['another algorithm', phc().replace('argon2id', 'argon2i')],
    ['another version', phc().replace('v=19', 'v=16')],
    ['memory above 128 MiB', phc({ m: 131073 })],
    ['a salt above 64 bytes', phc({ salt: b64(65) })],
    ['passes above 10', phc({ t: 11 })],
    ['parallelism above 4', phc({ p: 5 })],
    ['memory below 8 KiB per lane', phc({ m: 31, p: 4 })],
    ['a leading zero', phc().replace('t=3', 't=03')],
    ['a zero', phc().replace('t=3', 't=0')],
    ['base64 padding', phc({ salt: `${b64(16)}==` })],
    ['non-canonical base64', phc({ salt: `${b64(16).slice(0, -1)}B` })],
    ['a salt below 8 bytes', phc({ salt: b64(7) })],
    ['a tag below 16 bytes', phc({ tag: b64(15) })],
    ['a tag above 64 bytes', phc({ tag: b64(65) })],
    ['trailing text', `${phc()}\n`],
    ['not a string', undefined as unknown as string],
  ])('refuses %s', async (_label, stored) => {
    expect(() => needsRehash(stored)).toThrow(CryptoInputError);
    await expect(verifyPassword(stored, 'x')).rejects.toThrow(CryptoInputError);
  });
});

describe('needsRehash', () => {
  it.each([
    ['memory', phc({ m: 32768 })],
    ['passes', phc({ t: 2 })],
    ['parallelism', phc({ p: 2 })],
    ['salt length', phc({ salt: b64(32) })],
    ['tag length', phc({ tag: b64(64) })],
  ])('is true when %s differs from today', (_label, stored) => {
    expect(needsRehash(stored)).toBe(true);
  });

  it("is false for today's parameters", () => {
    expect(needsRehash(phc())).toBe(false);
  });
});
