// SPDX-License-Identifier: Apache-2.0

/**
 * A caller passed something this package refuses to work with (wrong length, wrong type,
 * malformed stored hash). It is a bug or corrupted data, never an expected outcome, so it is
 * thrown, not returned. The message names the argument, never its value.
 */
export class CryptoInputError extends Error {
  override readonly name = 'CryptoInputError';
}
