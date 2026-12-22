// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createKeyring, kekFor, kekId, loadKeyringFile, parseKeyring } from './keyring.js';

const newKey = () => new Uint8Array(randomBytes(32));

describe('kekId', () => {
  it('is a stable 16-byte fingerprint of the key', () => {
    const key = newKey();
    expect(kekId(key)).toMatch(/^[0-9a-f]{32}$/);
    expect(kekId(key)).toBe(kekId(Uint8Array.from(key)));
    expect(kekId(key)).not.toBe(kekId(newKey()));
  });

  it('matches the documented derivation', () => {
    // SHA-256("vrata:kek-id:v1" || 32 zero bytes), first 16 bytes.
    expect(kekId(new Uint8Array(32))).toBe('5e4bd899bfbc916028b64bc28188b31e');
  });
});

describe('createKeyring', () => {
  it('uses the first KEK for writes and knows all of them', () => {
    const a = newKey();
    const b = newKey();
    const keyring = createKeyring([
      { id: kekId(a), key: a },
      { id: kekId(b), key: b },
    ]);
    expect(keyring.currentKekId).toBe(kekId(a));
    expect(keyring.kekIds).toEqual([kekId(a), kekId(b)]);
    expect(keyring.has(kekId(b))).toBe(true);
    expect(keyring.has('0'.repeat(32))).toBe(false);
    expect(Object.isFrozen(keyring)).toBe(true);
  });

  it('SEC-DATA-03: never shows key material when serialised', () => {
    const key = newKey();
    const keyring = createKeyring([{ id: kekId(key), key }]);
    const json = JSON.stringify(keyring);
    expect(json).toBe(JSON.stringify({ kekIds: [kekId(key)] }));
    expect(json).not.toContain(Buffer.from(key).toString('base64'));
  });

  it('copies keys so later changes to the input do not affect it', () => {
    const key = newKey();
    const keyring = createKeyring([{ id: kekId(key), key }]);
    const original = Uint8Array.from(key);
    key.fill(0);
    expect(kekFor(keyring, kekId(original)).key).toEqual(original);
  });

  it('refuses an empty list, bad ids, bad key lengths and duplicates', () => {
    const key = newKey();
    const id = kekId(key);
    expect(() => createKeyring([])).toThrow(
      new RangeError('createKeyring: at least one KEK is required'),
    );
    const badId = new TypeError('createKeyring: id must be 32 lower-case hex characters');
    expect(() => createKeyring([{ id: `a${id}`, key }])).toThrow(badId);
    expect(() => createKeyring([{ id: `${id}a`, key }])).toThrow(badId);
    expect(() => createKeyring([{ id: id.toUpperCase(), key }])).toThrow(badId);
    expect(() => createKeyring([{ id: id.slice(2), key }])).toThrow(badId);
    expect(() => createKeyring([{ id, key: key.subarray(1) }])).toThrow(
      new RangeError('createKeyring: key must be 32 bytes'),
    );
    expect(() => createKeyring([{ id, key: 'x' as unknown as Uint8Array }])).toThrow(
      new RangeError('createKeyring: key must be 32 bytes'),
    );
    expect(() =>
      createKeyring([
        { id, key },
        { id, key },
      ]),
    ).toThrow(new RangeError('createKeyring: duplicate KEK id'));
  });
});

describe('kekFor', () => {
  it('refuses an unknown id or a keyring it did not create', () => {
    const key = newKey();
    const keyring = createKeyring([{ id: kekId(key), key }]);
    expect(() => kekFor(keyring, '0'.repeat(32))).toThrow(
      new RangeError('kekFor: unknown keyring or KEK id'),
    );
    const forged = { ...keyring };
    expect(() => kekFor(forged, kekId(key))).toThrow(
      new RangeError('kekFor: unknown keyring or KEK id'),
    );
  });
});

describe('parseKeyring / loadKeyringFile', () => {
  it('reads base64 keys, newest first, ignoring blank lines and CRLF', () => {
    const a = newKey();
    const b = newKey();
    const text = `\n${Buffer.from(a).toString('base64')}\r\n\n  ${Buffer.from(b).toString('base64')}  \n`;
    const keyring = parseKeyring(text);
    expect(keyring.kekIds).toEqual([kekId(a), kekId(b)]);
  });

  it('refuses invalid base64, wrong key lengths and empty files', () => {
    expect(() => parseKeyring('not base64!')).toThrow(TypeError);
    expect(() => parseKeyring('QUJD=')).toThrow(TypeError);
    expect(() => parseKeyring(Buffer.from(newKey().subarray(1)).toString('base64'))).toThrow(
      RangeError,
    );
    expect(() => parseKeyring('\n\n')).toThrow(RangeError);
  });

  it('refuses a key of zeros, as an unfilled secret file leaves', () => {
    expect(() => parseKeyring(Buffer.alloc(32).toString('base64'))).toThrow('key is all zeros');
  });

  it('error messages never contain key material', () => {
    const bad = `${Buffer.from(newKey()).toString('base64')}\n${'A'.repeat(43)}#`;
    expect(() => parseKeyring(bad)).toThrow(/^parseKeyring: line 2 is not valid base64$/);
  });

  it('loads the KEK file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vrata-kek-'));
    try {
      const key = newKey();
      const path = join(dir, 'kek');
      writeFileSync(path, `${Buffer.from(key).toString('base64')}\n`);
      expect(loadKeyringFile(path).currentKekId).toBe(kekId(key));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
