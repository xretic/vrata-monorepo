// SPDX-License-Identifier: Apache-2.0
import { createKeyring, kekId, randomToken, type Keyring } from '@vrata/crypto';

/** A keyring with a fresh key, for this run only. */
export function testKeyring(): Keyring {
  const key = new Uint8Array(Buffer.from(randomToken(32), 'base64url'));
  return createKeyring([{ id: kekId(key), key }]);
}
