// SPDX-License-Identifier: Apache-2.0
// Key-encryption keys (KEKs). Phase 1 source: the file named by VRATA_KEK_FILE, one base64 key
// of 32 random bytes per line, newest first (same rotation model as cookie keys). The key id is
// a fingerprint of the key, so the file needs no extra metadata and ids cannot drift from keys.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ENVELOPE } from './params.js';

export interface KeyEncryptionKey {
  /** 16 bytes as 32 lower-case hex characters. */
  readonly id: string;
  readonly key: Uint8Array;
}

/** Holds KEKs without exposing them: key bytes are reachable only inside this package. */
export interface Keyring {
  /** The KEK used for new writes (the first one given). */
  readonly currentKekId: string;
  readonly kekIds: readonly string[];
  has(id: string): boolean;
}

const ID = /^[0-9a-f]{32}$/;
const keys = new WeakMap<Keyring, ReadonlyMap<string, Uint8Array>>();

/** Fingerprint of a KEK: the first 16 bytes of SHA-256("vrata:kek-id:v1" || key). */
export function kekId(key: Uint8Array): string {
  return createHash('sha256')
    .update('vrata:kek-id:v1')
    .update(key)
    .digest()
    .subarray(0, ENVELOPE.kekIdLength)
    .toString('hex');
}

/** Newest KEK first. Throws on an empty list, a bad id or key length, a key of zeros, or a
 * duplicate id. */
export function createKeyring(keks: readonly KeyEncryptionKey[]): Keyring {
  const [first] = keks;
  if (first === undefined) throw new RangeError('createKeyring: at least one KEK is required');
  const map = new Map<string, Uint8Array>();
  for (const { id, key } of keks) {
    if (!ID.test(id)) throw new TypeError('createKeyring: id must be 32 lower-case hex characters');
    if (!(key instanceof Uint8Array) || key.length !== ENVELOPE.keyLength) {
      throw new RangeError(`createKeyring: key must be ${String(ENVELOPE.keyLength)} bytes`);
    }
    if (key.every((byte) => byte === 0)) throw new RangeError('createKeyring: key is all zeros');
    if (map.has(id)) throw new RangeError('createKeyring: duplicate KEK id');
    map.set(id, Uint8Array.from(key));
  }
  const ids = Object.freeze([...map.keys()]);
  const keyring: Keyring = Object.freeze({
    currentKekId: first.id,
    kekIds: ids,
    has: (id: string) => map.has(id),
    // Logging a keyring shows ids only.
    toJSON: () => ({ kekIds: ids }),
  });
  keys.set(keyring, map);
  return keyring;
}

/** Package-internal: the key bytes for an id. */
export function kekFor(keyring: Keyring, id: string): KeyEncryptionKey {
  const key = keys.get(keyring)?.get(id);
  if (key === undefined) throw new RangeError('kekFor: unknown keyring or KEK id');
  return { id, key };
}

/** Parses the KEK file format: base64 keys, one per line, newest first; blank lines ignored. */
export function parseKeyring(text: string): Keyring {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const keks = lines.map((line, index) => {
    const key = Buffer.from(line, 'base64');
    // Strict base64: Node skips invalid characters, so decoding must re-encode to the same text.
    if (key.toString('base64') !== line) {
      throw new TypeError(`parseKeyring: line ${String(index + 1)} is not valid base64`);
    }
    return { id: kekId(key), key: new Uint8Array(key) };
  });
  return createKeyring(keks);
}

/** Reads VRATA_KEK_FILE. Errors name the problem, never the key material. */
export function loadKeyringFile(path: string): Keyring {
  return parseKeyring(readFileSync(path, 'utf8'));
}
