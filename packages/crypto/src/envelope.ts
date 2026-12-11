// SPDX-License-Identifier: Apache-2.0
// Envelope encryption of recoverable secrets (SEC-DATA-01, docs/security/cryptography.md):
//
//   version(1) || kek_id(16) || wrapped_dek(60: iv | ct | tag) || iv(12) || ct(n) || tag(16)
//
// A fresh 256-bit data key (DEK) encrypts the value with AES-256-GCM under the AAD
// "vrata:v1:<table>:<column>:<row_id>", so a value copied to another row or column does not
// decrypt. The DEK is wrapped with the key-encryption key (KEK) under the header
// (version || kek_id) as AAD, so the key ID cannot be swapped either.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { CryptoInputError, DecryptionError } from './errors.js';
import { ENVELOPE } from './params.js';

export interface AadParts {
  /** Table name, e.g. `clients`. Lowercase letters, digits, `_`. */
  readonly table: string;
  /** Column name, e.g. `secret_enc`. Lowercase letters, digits, `_`. */
  readonly column: string;
  /** Primary key of the row, e.g. a UUID. Letters, digits, `-`, `_`; at most 128. */
  readonly rowId: string;
}

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;
const ROW_ID = /^[A-Za-z0-9_-]{1,128}$/;
const WRAPPED_BYTES = ENVELOPE.ivBytes + ENVELOPE.keyBytes + ENVELOPE.tagBytes;
const HEADER_BYTES = 1 + ENVELOPE.keyIdBytes;
const MIN_BYTES = HEADER_BYTES + WRAPPED_BYTES + ENVELOPE.ivBytes + ENVELOPE.tagBytes;
const KEY_ID_LABEL = 'vrata:kek-id:v1:';

interface Kek {
  readonly id: Buffer;
  readonly key: Buffer;
}

/** Keys of each keyring; only this module can read them. */
type Keks = readonly [Kek, ...Kek[]];
const KEKS = new WeakMap<Keyring, Keks>();

/**
 * Loaded key-encryption keys, newest first. New values are encrypted with the newest; older
 * ones stay to decrypt what they wrapped until a re-wrap job has moved everything. The keys
 * are not reachable from outside this module and never appear in logs or JSON. Build one with
 * createKeyring or parseKeyring; a Keyring made any other way holds no keys and fails closed.
 */
export class Keyring {
  /** Number of loaded keys, for start-up logs. */
  get size(): number {
    return KEKS.get(this)?.length ?? 0;
  }

  toJSON(): string {
    return '[Keyring]';
  }

  [inspect.custom](): string {
    return '[Keyring]';
  }
}

function keksOf(keyring: Keyring): Keks {
  const keks = keyring instanceof Keyring ? KEKS.get(keyring) : undefined;
  if (keks === undefined) throw new CryptoInputError('keyring must come from createKeyring');
  return keks;
}

/** Key ID: the first 16 bytes of SHA-256 over a label and the key; it reveals nothing usable. */
function keyIdOf(key: Buffer): Buffer {
  return createHash('sha256')
    .update(KEY_ID_LABEL)
    .update(key)
    .digest()
    .subarray(0, ENVELOPE.keyIdBytes);
}

/** Builds a keyring from raw 32-byte keys, newest first. */
export function createKeyring(keys: readonly Uint8Array[]): Keyring {
  if (!Array.isArray(keys)) throw new CryptoInputError('keys must be a list');
  const keks = keys.map((key) => {
    if (!(key instanceof Uint8Array) || key.length !== ENVELOPE.keyBytes) {
      throw new CryptoInputError(`every key must be ${String(ENVELOPE.keyBytes)} bytes`);
    }
    const copy = Buffer.from(key);
    return { id: keyIdOf(copy), key: copy };
  });
  const ids = new Set(keks.map((kek) => kek.id.toString('hex')));
  if (ids.size !== keks.length) throw new CryptoInputError('keys must not repeat');
  const [newest, ...older] = keks;
  if (newest === undefined) throw new CryptoInputError('keys must not be empty');
  const keyring = new Keyring();
  KEKS.set(keyring, [newest, ...older]);
  return keyring;
}

/**
 * Parses the content of VRATA_KEK_FILE: one base64-encoded 32-byte key per line, newest first;
 * blank lines are ignored. Errors never quote the file.
 */
export function parseKeyring(content: string): Keyring {
  if (typeof content !== 'string') throw new CryptoInputError('KEK file content must be text');
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const keys = lines.map((line, index) => {
    const key = Buffer.from(line, 'base64');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(line) || key.toString('base64') !== line) {
      throw new CryptoInputError(`KEK file line ${String(index + 1)} is not canonical base64`);
    }
    return key;
  });
  return createKeyring(keys);
}

const matches = (pattern: RegExp, value: unknown): value is string =>
  typeof value === 'string' && pattern.test(value);

function aadOf(parts: AadParts): Buffer {
  // Checked at runtime too: callers may pass values read from untyped sources.
  const value: unknown = parts;
  if (typeof value !== 'object' || value === null) {
    throw new CryptoInputError('aad must name a table, a column and a row ID');
  }
  const { table, column, rowId } = value as Record<string, unknown>;
  if (matches(IDENTIFIER, table) && matches(IDENTIFIER, column) && matches(ROW_ID, rowId)) {
    return Buffer.from(`vrata:v1:${table}:${column}:${rowId}`, 'utf8');
  }
  throw new CryptoInputError('aad must name a table, a column and a row ID');
}

function seal(key: Buffer, plaintext: Uint8Array, aad: Buffer): Buffer {
  const iv = randomBytes(ENVELOPE.ivBytes);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: ENVELOPE.tagBytes });
  cipher.setAAD(aad);
  return Buffer.concat([iv, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

function open(key: Buffer, sealed: Buffer, aad: Buffer): Buffer {
  const iv = sealed.subarray(0, ENVELOPE.ivBytes);
  const tag = sealed.subarray(sealed.length - ENVELOPE.tagBytes);
  const body = sealed.subarray(ENVELOPE.ivBytes, sealed.length - ENVELOPE.tagBytes);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: ENVELOPE.tagBytes });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

/** Encrypts a value for one table, column and row with the newest KEK. */
export function encrypt(keyring: Keyring, plaintext: Uint8Array, aad: AadParts): Uint8Array {
  const [kek] = keksOf(keyring);
  if (!(plaintext instanceof Uint8Array)) throw new CryptoInputError('plaintext must be bytes');
  const aadBytes = aadOf(aad);
  const header = Buffer.concat([Buffer.from([ENVELOPE.version]), kek.id]);
  const dek = randomBytes(ENVELOPE.keyBytes);
  try {
    const wrapped = seal(kek.key, dek, header);
    return new Uint8Array(Buffer.concat([header, wrapped, seal(dek, plaintext, aadBytes)]));
  } finally {
    dek.fill(0);
  }
}

/**
 * Decrypts a value encrypted for the same table, column and row. Every failure (format,
 * unknown key, wrong AAD, tampering) throws the same DecryptionError.
 */
export function decrypt(keyring: Keyring, ciphertext: Uint8Array, aad: AadParts): Uint8Array {
  const keks = keksOf(keyring);
  if (!(ciphertext instanceof Uint8Array)) throw new CryptoInputError('ciphertext must be bytes');
  const aadBytes = aadOf(aad);
  const bytes = Buffer.from(ciphertext);
  if (bytes.length < MIN_BYTES || bytes[0] !== ENVELOPE.version) throw new DecryptionError();
  const header = bytes.subarray(0, HEADER_BYTES);
  const id = header.subarray(1);
  const kek = keks.find((candidate) => candidate.id.equals(id));
  if (kek === undefined) throw new DecryptionError();
  let dek: Buffer | undefined;
  try {
    dek = open(kek.key, bytes.subarray(HEADER_BYTES, HEADER_BYTES + WRAPPED_BYTES), header);
    return new Uint8Array(open(dek, bytes.subarray(HEADER_BYTES + WRAPPED_BYTES), aadBytes));
  } catch {
    throw new DecryptionError();
  } finally {
    dek?.fill(0);
  }
}
