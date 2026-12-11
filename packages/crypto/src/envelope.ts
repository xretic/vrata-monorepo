// SPDX-License-Identifier: Apache-2.0
// Envelope encryption of recoverable secrets (SEC-DATA-01, docs/security/cryptography.md):
//
//   version(1) || kek_id(16) || wrapped_dek(60: iv | ct | tag) || iv(12) || ct(n) || tag(16)
//
// A fresh 256-bit data key (DEK) encrypts the value with AES-256-GCM under the AAD
// "vrata:v1:<table>:<column>:<row_id>", so a value copied to another row or column does not
// decrypt. The DEK is wrapped with the key-encryption key (KEK) under the header
// (version || kek_id) as AAD, so the key ID cannot be swapped either.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createSecretKey,
  randomBytes,
  randomFillSync,
  type KeyObject,
} from 'node:crypto';
import { inspect } from 'node:util';
import { CryptoInputError, DecryptionError } from './errors.js';
import { ENVELOPE } from './params.js';

export interface AadParts {
  /** Table name, e.g. `clients`. Lowercase letters, digits, `_`. */
  readonly table: string;
  /** Column name, e.g. `secret_enc`. Lowercase letters, digits, `_`. */
  readonly column: string;
  /**
   * Primary key of the row, e.g. a UUID. Lowercase letters, digits, `-`, `_`; at most 128.
   * Lower case only, so a UUID cannot be written in one case and read back in another.
   */
  readonly rowId: string;
}

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;
const ROW_ID = /^[a-z0-9_-]{1,128}$/;
const WRAPPED_BYTES = ENVELOPE.ivBytes + ENVELOPE.keyBytes + ENVELOPE.tagBytes;
const HEADER_BYTES = 1 + ENVELOPE.keyIdBytes;
const MIN_BYTES = HEADER_BYTES + WRAPPED_BYTES + ENVELOPE.ivBytes + ENVELOPE.tagBytes;
const KEY_ID_LABEL = 'vrata:kek-id:v1:';

interface Kek {
  readonly id: Buffer;
  /** Native key object: the bytes live outside the JavaScript heap and the Buffer pool. */
  readonly key: KeyObject;
}

/** Keys of each keyring; only this module can read them. */
type Keks = readonly [Kek, ...Kek[]];
const KEKS = new WeakMap<Keyring, Keks>();

/**
 * Loaded key-encryption keys, newest first. New values are encrypted with the newest; older
 * ones stay to decrypt what they wrapped until a re-wrap job has moved everything. No public
 * path leads to the keys and they never appear in logs or JSON. Raw key bytes are held as
 * native KeyObjects and the copies this module makes are zeroed: best effort, since
 * JavaScript cannot guarantee that no other copy exists. Build one with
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
    // Not from the shared Buffer pool, so the bytes do not sit next to unrelated buffers.
    const copy = Buffer.allocUnsafeSlow(ENVELOPE.keyBytes);
    copy.set(key);
    try {
      if (copy.every((byte) => byte === copy[0])) {
        throw new CryptoInputError('a key must not be a constant byte (placeholder?)');
      }
      return { id: keyIdOf(copy), key: createSecretKey(copy) };
    } finally {
      copy.fill(0);
    }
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
  const keys: Buffer[] = [];
  try {
    for (const [index, raw] of content.split(/\r?\n/).entries()) {
      const line = raw.trim();
      if (line === '') continue;
      const key = Buffer.from(line, 'base64');
      keys.push(key);
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(line) || key.toString('base64') !== line) {
        throw new CryptoInputError(`KEK file line ${String(index + 1)} is not canonical base64`);
      }
    }
    return createKeyring(keys);
  } finally {
    for (const key of keys) key.fill(0);
  }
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

function seal(key: KeyObject | Buffer, plaintext: Uint8Array, aad: Buffer): Buffer {
  const iv = randomBytes(ENVELOPE.ivBytes);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: ENVELOPE.tagBytes });
  cipher.setAAD(aad);
  return Buffer.concat([iv, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

/** Plaintext in a buffer of its own (not pooled); zeroed if authentication fails. */
function open(key: KeyObject | Buffer, sealed: Buffer, aad: Buffer): Buffer {
  const iv = sealed.subarray(0, ENVELOPE.ivBytes);
  const tag = sealed.subarray(sealed.length - ENVELOPE.tagBytes);
  const body = sealed.subarray(ENVELOPE.ivBytes, sealed.length - ENVELOPE.tagBytes);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: ENVELOPE.tagBytes });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  const plaintext = decipher.update(body);
  try {
    // GCM's final() returns nothing; it only checks the tag.
    decipher.final();
    return plaintext;
  } catch (error) {
    plaintext.fill(0);
    throw error;
  }
}

/** Encrypts a value for one table, column and row with the newest KEK. */
export function encrypt(keyring: Keyring, plaintext: Uint8Array, aad: AadParts): Uint8Array {
  const [kek] = keksOf(keyring);
  if (!(plaintext instanceof Uint8Array)) throw new CryptoInputError('plaintext must be bytes');
  const aadBytes = aadOf(aad);
  const header = Buffer.concat([Buffer.from([ENVELOPE.version]), kek.id]);
  const dek = randomFillSync(Buffer.allocUnsafeSlow(ENVELOPE.keyBytes));
  try {
    const wrapped = seal(kek.key, dek, header);
    return new Uint8Array(Buffer.concat([header, wrapped, seal(dek, plaintext, aadBytes)]));
  } finally {
    dek.fill(0);
  }
}

/**
 * Decrypts a value encrypted for the same table, column and row. Every failure (format,
 * version, unknown key, wrong AAD, tampering) leaves through one throw of DecryptionError.
 */
export function decrypt(keyring: Keyring, ciphertext: Uint8Array, aad: AadParts): Uint8Array {
  const keks = keksOf(keyring);
  if (!(ciphertext instanceof Uint8Array)) throw new CryptoInputError('ciphertext must be bytes');
  const aadBytes = aadOf(aad);
  const bytes = Buffer.from(ciphertext);
  let dek: Buffer | undefined;
  let plaintext: Buffer | undefined;
  try {
    const header = bytes.subarray(0, HEADER_BYTES);
    const id = header.subarray(1);
    const kek = keks.find((candidate) => candidate.id.equals(id));
    if (bytes.length < MIN_BYTES || bytes[0] !== ENVELOPE.version || kek === undefined) {
      throw new Error('envelope');
    }
    dek = open(kek.key, bytes.subarray(HEADER_BYTES, HEADER_BYTES + WRAPPED_BYTES), header);
    plaintext = open(dek, bytes.subarray(HEADER_BYTES + WRAPPED_BYTES), aadBytes);
    // A fresh, exactly sized copy for the caller; the intermediate is zeroed below.
    return Uint8Array.from(plaintext);
  } catch {
    throw new DecryptionError();
  } finally {
    dek?.fill(0);
    plaintext?.fill(0);
  }
}
