// SPDX-License-Identifier: Apache-2.0

/**
 * The only error `decrypt` throws. It never says why decryption failed (unknown key, wrong
 * AAD, tampered bytes, bad format), so callers cannot be turned into an oracle.
 */
export class DecryptionError extends Error {
  constructor() {
    super('decryption failed');
    this.name = 'DecryptionError';
  }
}
