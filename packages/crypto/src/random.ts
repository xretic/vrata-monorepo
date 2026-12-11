// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { CryptoInputError } from './errors.js';
import { TOKEN_BYTES } from './params.js';

/** A random token from the operating system CSPRNG, base64url without padding. */
export function randomToken(bytes: number = TOKEN_BYTES.default): string {
  if (!Number.isInteger(bytes) || bytes < TOKEN_BYTES.min || bytes > TOKEN_BYTES.max) {
    throw new CryptoInputError(
      `bytes must be an integer from ${String(TOKEN_BYTES.min)} to ${String(TOKEN_BYTES.max)}`,
    );
  }
  return randomBytes(bytes).toString('base64url');
}
