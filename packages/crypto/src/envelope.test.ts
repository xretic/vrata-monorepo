// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  createKeyring,
  decrypt,
  encrypt,
  Keyring,
  parseKeyring,
  type AadParts,
} from './envelope.js';
import { CryptoInputError, DecryptionError } from './errors.js';

const aad: AadParts = {
  table: 'clients',
  column: 'secret_enc',
  rowId: '0193b2c4-7d3e-7a00-8000-000000000001',
};
const key = () => randomBytes(32);
const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8');

describe('encrypt / decrypt', () => {
  const keyring = createKeyring([key()]);

  it('SEC-DATA-01: round-trips any value (property)', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), (plaintext) => {
        expect(decrypt(keyring, encrypt(keyring, plaintext, aad), aad)).toEqual(plaintext);
      }),
    );
  });

  it('SEC-DATA-01: writes the v1 layout and never the same bytes twice', () => {
    const plaintext = Buffer.from('client secret');
    const first = encrypt(keyring, plaintext, aad);

    // version(1) + kek_id(16) + wrapped_dek(60) + iv(12) + ct(n) + tag(16)
    expect(first).toHaveLength(1 + 16 + 60 + 12 + plaintext.length + 16);
    expect(first[0]).toBe(1);
    expect(Buffer.from(first).includes(plaintext)).toBe(false);
    expect(encrypt(keyring, plaintext, aad)).not.toEqual(first);
  });

  it('SEC-DATA-01: every flipped bit, a missing byte or an extra byte makes decryption fail', () => {
    const ciphertext = encrypt(keyring, Buffer.from('client secret'), aad);
    // Every bit, not a sample: header, wrapped key, IVs, ciphertext and tags alike.
    for (let bit = 0; bit < ciphertext.length * 8; bit += 1) {
      const tampered = Uint8Array.from(ciphertext);
      tampered[bit >> 3] = (tampered[bit >> 3] ?? 0) ^ (1 << (bit & 7));
      expect(() => decrypt(keyring, tampered, aad), `bit ${String(bit)}`).toThrow(DecryptionError);
    }
    const longer = new Uint8Array(ciphertext.length + 1);
    longer.set(ciphertext);

    expect(() => decrypt(keyring, ciphertext.subarray(0, -1), aad)).toThrow(DecryptionError);
    expect(() => decrypt(keyring, longer, aad)).toThrow(DecryptionError);
  });

  it.each([
    ['another table', { ...aad, table: 'identity_providers' }],
    ['another column', { ...aad, column: 'other_enc' }],
    ['another row', { ...aad, rowId: '0193b2c4-7d3e-7a00-8000-000000000002' }],
  ])('SEC-DATA-01: a value copied to %s does not decrypt', (_label, other) => {
    const ciphertext = encrypt(keyring, Buffer.from('client secret'), aad);
    expect(() => decrypt(keyring, ciphertext, other)).toThrow(DecryptionError);
  });

  it('fails the same way for a truncated value, another version or an unknown key', () => {
    const ciphertext = encrypt(keyring, Buffer.from('x'), aad);
    const otherVersion = Uint8Array.from(ciphertext);
    otherVersion[0] = 2;

    for (const bad of [ciphertext.subarray(0, 104), otherVersion]) {
      expect(() => decrypt(keyring, bad, aad)).toThrow(new DecryptionError());
    }
    expect(() => decrypt(createKeyring([key()]), ciphertext, aad)).toThrow(new DecryptionError());
  });
});

describe('key rotation', () => {
  it('encrypts with the newest key and still decrypts with older ones', () => {
    const [older, newer] = [key(), key()];
    const before = encrypt(createKeyring([older]), Buffer.from('old'), aad);
    const rotated = createKeyring([newer, older]);
    const after = encrypt(rotated, Buffer.from('new'), aad);

    expect(text(decrypt(rotated, before, aad))).toBe('old');
    expect(text(decrypt(createKeyring([newer]), after, aad))).toBe('new');
    expect(() => decrypt(createKeyring([older]), after, aad)).toThrow(DecryptionError);
  });
});

describe('createKeyring / parseKeyring', () => {
  const repeated = key().toString('base64');

  it('names the real line of a bad key, blank lines included', () => {
    expect(() => parseKeyring(`${key().toString('base64')}\n\n\nnot-base64\n`)).toThrow('line 4');
  });

  it("keeps its own copy of the keys: zeroing the caller's bytes changes nothing", () => {
    const raw = key();
    const keyring = createKeyring([raw]);
    const ciphertext = encrypt(keyring, Buffer.from('x'), aad);
    raw.fill(0);

    expect(text(decrypt(keyring, ciphertext, aad))).toBe('x');
  });

  it('parses one base64 key per line, newest first, ignoring blank lines and CRLF', () => {
    const [newer, older] = [key(), key()];
    const keyring = parseKeyring(`${newer.toString('base64')}\r\n\n${older.toString('base64')}\n`);
    const ciphertext = encrypt(keyring, Buffer.from('x'), aad);

    expect(keyring.size).toBe(2);
    expect(text(decrypt(createKeyring([newer]), ciphertext, aad))).toBe('x');
  });

  it.each([
    ['an empty file', ''],
    ['a 16-byte key', randomBytes(16).toString('base64')],
    ['base64url', key().toString('base64url').replace(/^./, '-')],
    ['a repeated key', `${repeated}\n${repeated}`],
    ['an all-zero placeholder key', Buffer.alloc(32).toString('base64')],
    ['not text', 42 as unknown as string],
  ])('refuses %s without quoting it', (_label, content) => {
    let error: unknown;
    try {
      parseKeyring(content);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(CryptoInputError);
    if (typeof content === 'string' && content !== '') {
      expect((error as Error).message).not.toContain(content.slice(0, 8));
    }
  });

  it('refuses something that is not a list of 32-byte keys', () => {
    expect(() => createKeyring('nope' as unknown as Uint8Array[])).toThrow(CryptoInputError);
    expect(() => createKeyring(['x' as unknown as Uint8Array])).toThrow(CryptoInputError);
  });

  it('never shows its keys in JSON or inspect output', () => {
    const raw = key();
    const keyring = createKeyring([raw]);

    expect(JSON.stringify({ keyring })).toBe('{"keyring":"[Keyring]"}');
    expect(inspect(keyring)).toBe('[Keyring]');
    expect(inspect(keyring, { showHidden: true, depth: 5 })).not.toContain(
      raw.toString('hex').slice(0, 8),
    );
  });

  it('a Keyring not made by createKeyring holds no keys and fails closed', () => {
    const forged = new Keyring();

    expect(forged.size).toBe(0);
    expect(() => encrypt(forged, Buffer.from('x'), aad)).toThrow(CryptoInputError);
    expect(() => decrypt(forged, new Uint8Array(200), aad)).toThrow(CryptoInputError);
    expect(() => encrypt({} as unknown as Keyring, Buffer.from('x'), aad)).toThrow(
      CryptoInputError,
    );
  });
});

describe('input validation', () => {
  const keyring = createKeyring([key()]);

  it.each([
    ['an empty table', { ...aad, table: '' }],
    ['a table with a colon', { ...aad, table: 'clients:x' }],
    ['an upper-case column', { ...aad, column: 'Secret' }],
    ['a row ID with a colon', { ...aad, rowId: 'a:b' }],
    ['an upper-case row ID', { ...aad, rowId: aad.rowId.toUpperCase() }],
    ['a row ID above 128 characters', { ...aad, rowId: 'a'.repeat(129) }],
    ['a missing row ID', { table: 'clients', column: 'secret_enc' } as AadParts],
    ['no AAD', null as unknown as AadParts],
  ])('refuses %s', (_label, parts) => {
    expect(() => encrypt(keyring, Buffer.from('x'), parts)).toThrow(CryptoInputError);
    expect(() => decrypt(keyring, new Uint8Array(200), parts)).toThrow(CryptoInputError);
  });

  it('refuses a plaintext or ciphertext that is not bytes', () => {
    expect(() => encrypt(keyring, 'x' as unknown as Uint8Array, aad)).toThrow(CryptoInputError);
    expect(() => decrypt(keyring, 'x' as unknown as Uint8Array, aad)).toThrow(CryptoInputError);
  });
});
