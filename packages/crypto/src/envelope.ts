// SPDX-License-Identifier: Apache-2.0
// Envelope encryption of recoverable secrets (SEC-DATA-01, docs/security/cryptography.md):
// AES-256-GCM with a fresh data key per record, wrapped by a key-encryption key (KEK) that
// lives outside the database.
//
//   ciphertext = version(1) || kek_id(16) || wrapped_dek(60: iv|ct|tag) || iv(12) || ct(n) || tag(16)
//
// Both GCM operations authenticate the header and the record AAD
// ("vrata:v1:" + table + ":" + column + ":" + row_id), so a value cannot be moved to another
// row or column, re-labelled with another KEK id, or have its wrapped key swapped.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DecryptionError } from './errors.js';
import { kekFor, type Keyring } from './keyring.js';
import { ENVELOPE } from './params.js';

export interface AadParts {
  readonly table: string;
  readonly column: string;
  readonly rowId: string;
}

const NAME = /^[a-z][a-z0-9_]*$/;
const WRAPPED_DEK_LENGTH = ENVELOPE.ivLength + ENVELOPE.keyLength + ENVELOPE.tagLength;
const HEADER_LENGTH = 1 + ENVELOPE.kekIdLength + WRAPPED_DEK_LENGTH;
const MIN_LENGTH = HEADER_LENGTH + ENVELOPE.ivLength + ENVELOPE.tagLength;
const ALGORITHM = 'aes-256-gcm';

/** Throws on misuse: table and column are SQL identifiers, the row id is any non-empty text. */
function aadBytes(aad: AadParts): Buffer {
  if (!NAME.test(aad.table) || !NAME.test(aad.column)) {
    throw new TypeError('envelope: table and column must be lower-case SQL identifiers');
  }
  if (typeof aad.rowId !== 'string' || aad.rowId.length === 0) {
    throw new TypeError('envelope: rowId must be a non-empty string');
  }
  return Buffer.from(`vrata:v1:${aad.table}:${aad.column}:${aad.rowId}`);
}

function seal(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Buffer {
  const iv = randomBytes(ENVELOPE.ivLength);
  // Node's default GCM tag is 16 bytes; getAuthTag() returns all of it.
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]);
}

function open(key: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Buffer {
  const iv = sealed.subarray(0, ENVELOPE.ivLength);
  const tag = sealed.subarray(sealed.length - ENVELOPE.tagLength);
  const body = sealed.subarray(ENVELOPE.ivLength, sealed.length - ENVELOPE.tagLength);
  // Pinning the tag length matters: without it Node accepts truncated (4-, 8-byte) tags, which
  // would make forgeries feasible. Callers guarantee sealed.length >= iv + tag (MIN_LENGTH).
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: ENVELOPE.tagLength });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

/** Encrypts with the keyring's current (newest) KEK. */
export function encrypt(keyring: Keyring, plaintext: Uint8Array, aad: AadParts): Uint8Array {
  if (!(plaintext instanceof Uint8Array)) {
    throw new TypeError('encrypt: plaintext must be a Uint8Array');
  }
  const record = aadBytes(aad);
  const { id, key } = kekFor(keyring, keyring.currentKekId);
  const prefix = Buffer.concat([Buffer.of(ENVELOPE.version), Buffer.from(id, 'hex')]);

  const dek = randomBytes(ENVELOPE.keyLength);
  const wrapped = seal(key, dek, Buffer.concat([prefix, record]));
  const header = Buffer.concat([prefix, wrapped]);
  const body = seal(dek, plaintext, Buffer.concat([header, record]));
  return new Uint8Array(Buffer.concat([header, body]));
}

/** Decrypts a value written by `encrypt`. Every failure throws the same `DecryptionError`. */
export function decrypt(keyring: Keyring, ciphertext: Uint8Array, aad: AadParts): Uint8Array {
  if (!(ciphertext instanceof Uint8Array)) {
    throw new TypeError('decrypt: ciphertext must be a Uint8Array');
  }
  const record = aadBytes(aad);
  const data = Buffer.from(ciphertext.buffer, ciphertext.byteOffset, ciphertext.byteLength);
  // Defence in depth: both checks would also fail authentication below, with the same error.
  if (data.length < MIN_LENGTH || data[0] !== ENVELOPE.version) throw new DecryptionError();

  const id = data.subarray(1, 1 + ENVELOPE.kekIdLength).toString('hex');
  if (!keyring.has(id)) throw new DecryptionError();
  const { key } = kekFor(keyring, id);
  const prefix = data.subarray(0, 1 + ENVELOPE.kekIdLength);
  const header = data.subarray(0, HEADER_LENGTH);

  try {
    const dek = open(
      key,
      data.subarray(prefix.length, HEADER_LENGTH),
      Buffer.concat([prefix, record]),
    );
    return new Uint8Array(open(dek, data.subarray(HEADER_LENGTH), Buffer.concat([header, record])));
  } catch {
    throw new DecryptionError();
  }
}
