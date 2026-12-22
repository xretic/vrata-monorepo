// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, type AadParts } from './envelope.js';
import { DecryptionError } from './errors.js';
import { createKeyring, kekId } from './keyring.js';

function kek() {
  const key = new Uint8Array(randomBytes(32));
  return { id: kekId(key), key };
}

const aad: AadParts = { table: 'identity_providers', column: 'client_secret_enc', rowId: 'idp-1' };
const text = (value: string) => new TextEncoder().encode(value);
const HEADER = 1 + 16 + 60;

const arbAad = fc.record({
  table: fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/),
  column: fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/),
  rowId: fc.string({ minLength: 1, maxLength: 40 }),
});

describe('envelope encryption', () => {
  const keyring = createKeyring([kek()]);

  it('SEC-DATA-01: round-trips any plaintext and AAD', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), arbAad, (plaintext, parts) => {
        expect(decrypt(keyring, encrypt(keyring, plaintext, parts), parts)).toEqual(plaintext);
      }),
    );
  });

  it('writes format v1 with the current KEK id and the documented length', () => {
    const ciphertext = encrypt(keyring, text('secret'), aad);
    expect(ciphertext[0]).toBe(1);
    expect(Buffer.from(ciphertext.subarray(1, 17)).toString('hex')).toBe(keyring.currentKekId);
    expect(ciphertext).toHaveLength(HEADER + 12 + 6 + 16);
  });

  it('uses a fresh data key and IV for every write', () => {
    const a = encrypt(keyring, text('same'), aad);
    const b = encrypt(keyring, text('same'), aad);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it('SEC-DATA-01: any flipped bit makes decrypt throw', () => {
    const ciphertext = encrypt(keyring, text('client-secret-value'), aad);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: ciphertext.length - 1 }),
        fc.integer({ min: 0, max: 7 }),
        (index, bit) => {
          const tampered = Uint8Array.from(ciphertext);
          tampered[index] = (tampered[index] ?? 0) ^ (1 << bit);
          expect(() => decrypt(keyring, tampered, aad)).toThrow(DecryptionError);
        },
      ),
    );
  });

  it('SEC-DATA-01: wrong AAD throws (no moving values between rows or columns)', () => {
    fc.assert(
      fc.property(arbAad, arbAad, (written, read) => {
        fc.pre(JSON.stringify(written) !== JSON.stringify(read));
        const ciphertext = encrypt(keyring, text('x'), written);
        expect(() => decrypt(keyring, ciphertext, read)).toThrow(DecryptionError);
      }),
    );
  });

  it('SEC-DATA-01: a value cannot be re-labelled with another KEK the keyring holds', () => {
    const first = kek();
    const second = kek();
    const both = createKeyring([first, second]);
    const ciphertext = encrypt(both, text('x'), aad);
    const relabelled = Uint8Array.from(ciphertext);
    relabelled.set(Buffer.from(second.id, 'hex'), 1);
    expect(() => decrypt(both, relabelled, aad)).toThrow(DecryptionError);
  });

  it('SEC-DATA-01: swapping the wrapped data key between records throws', () => {
    const a = encrypt(keyring, text('a'), aad);
    const b = encrypt(keyring, text('b'), aad);
    const mixed = Uint8Array.from(a);
    mixed.set(b.subarray(17, HEADER), 17);
    expect(() => decrypt(keyring, mixed, aad)).toThrow(DecryptionError);
  });

  it('throws the same error for short input, unknown version or unknown KEK', () => {
    const ciphertext = encrypt(keyring, text('x'), aad);
    const otherVersion = Uint8Array.from(ciphertext);
    otherVersion[0] = 2;
    const other = createKeyring([kek()]);
    for (const [ring, value] of [
      [keyring, new Uint8Array(HEADER + 27)],
      [keyring, otherVersion],
      [other, ciphertext],
    ] as const) {
      expect(() => decrypt(ring, value, aad)).toThrow(DecryptionError);
      expect(() => decrypt(ring, value, aad)).toThrow(
        expect.objectContaining({ name: 'DecryptionError', message: 'decryption failed' }),
      );
    }
  });

  it('decrypts the shortest valid value (empty plaintext)', () => {
    const ciphertext = encrypt(keyring, new Uint8Array(), aad);
    expect(ciphertext).toHaveLength(HEADER + 28);
    expect(decrypt(keyring, ciphertext, aad)).toEqual(new Uint8Array());
  });

  it('reads values written with an older KEK after rotation, writes with the newest', () => {
    const old = kek();
    const fresh = kek();
    const before = encrypt(createKeyring([old]), text('x'), aad);
    const rotated = createKeyring([fresh, old]);
    expect(decrypt(rotated, before, aad)).toEqual(text('x'));
    const after = encrypt(rotated, text('y'), aad);
    expect(Buffer.from(after.subarray(1, 17)).toString('hex')).toBe(fresh.id);
  });

  it('decrypts from a view into a larger buffer', () => {
    const ciphertext = encrypt(keyring, text('x'), aad);
    const larger = new Uint8Array(ciphertext.length + 8);
    larger.set(ciphertext, 4);
    expect(decrypt(keyring, larger.subarray(4, 4 + ciphertext.length), aad)).toEqual(text('x'));
  });

  it.each([
    ['upper-case table', { ...aad, table: 'Users' }],
    ['colon in column', { ...aad, column: 'a:b' }],
    ['empty table', { ...aad, table: '' }],
    ['empty row id', { ...aad, rowId: '' }],
    ['non-string row id', { ...aad, rowId: 1 as unknown as string }],
  ])('refuses malformed AAD: %s', (name, parts) => {
    const error = name.includes('row')
      ? new TypeError('envelope: rowId must be a non-empty string')
      : new TypeError('envelope: table and column must be lower-case SQL identifiers');
    expect(() => encrypt(keyring, text('x'), parts)).toThrow(error);
    expect(() => decrypt(keyring, encrypt(keyring, text('x'), aad), parts)).toThrow(error);
  });

  it('encodes the AAD as UTF-8', () => {
    const parts = { ...aad, rowId: 'zażółć-🔑' };
    const ciphertext = encrypt(keyring, text('x'), parts);
    expect(decrypt(keyring, ciphertext, parts)).toEqual(text('x'));
    const latin1 = { ...aad, rowId: Buffer.from(parts.rowId, 'utf8').toString('latin1') };
    expect(() => decrypt(keyring, ciphertext, latin1)).toThrow(DecryptionError);
  });

  it('refuses non-byte plaintext or ciphertext', () => {
    expect(() => encrypt(keyring, 'x' as unknown as Uint8Array, aad)).toThrow(
      new TypeError('encrypt: plaintext must be a Uint8Array'),
    );
    expect(() => decrypt(keyring, 'x' as unknown as Uint8Array, aad)).toThrow(
      new TypeError('decrypt: ciphertext must be a Uint8Array'),
    );
  });
});
