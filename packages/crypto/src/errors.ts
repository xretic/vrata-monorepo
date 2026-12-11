// SPDX-License-Identifier: Apache-2.0

/**
 * A caller passed something this package refuses to work with (wrong length, wrong type,
 * malformed stored hash). It is a bug or corrupted data, never an expected outcome, so it is
 * thrown, not returned. The message names the argument, never its value.
 */
export class CryptoInputError extends Error {
  override readonly name = 'CryptoInputError';
}
/**
 * Decryption failed. One type and one message for every reason (wrong key, wrong AAD,
 * tampered bytes, unknown version or key), so the error is no oracle about why.
 */
export class DecryptionError extends Error {
  override readonly name = 'DecryptionError';

  constructor() {
    super('decryption failed');
  }
}
