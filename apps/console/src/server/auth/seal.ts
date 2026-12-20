// SPDX-License-Identifier: Apache-2.0
// Encryption of what the console keeps outside its own memory: sessions in Valkey and the
// sign-in state in a cookie. AES-256-GCM through `jose` (docs/security/cryptography.md), because
// frontend apps may not import `@vrata/crypto` (ADR-0013).
import 'server-only';

import { base64url, EncryptJWT, errors, jwtDecrypt } from 'jose';
import type { z } from 'zod';

const KEY_MANAGEMENT = 'dir';
const ENCRYPTION = 'A256GCM';

/** What a sealed value is for. A value sealed for one purpose does not open for another. */
export type SealPurpose = 'sign-in' | `session:${string}`;

export interface Seal {
  seal(purpose: SealPurpose, data: object, expiresAt: Date): Promise<string>;
  /** `undefined` if the value was changed, has expired, or was sealed for something else. */
  open<S extends z.ZodType>(
    purpose: SealPurpose,
    sealed: string,
    schema: S,
  ): Promise<z.output<S> | undefined>;
}

/** Seals with the first key and opens with any, so that a new key signs nobody out. */
export function createSeal(keysBase64: readonly string[]): Seal {
  const keys = keysBase64.map((key) =>
    base64url.decode(key.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')),
  );
  const [newest] = keys;
  if (newest === undefined) throw new Error('no session key');
  return {
    seal: (purpose, data, expiresAt) =>
      new EncryptJWT({ data })
        .setProtectedHeader({ alg: KEY_MANAGEMENT, enc: ENCRYPTION })
        .setAudience(purpose)
        .setExpirationTime(expiresAt)
        .encrypt(newest),
    open: async (purpose, sealed, schema) => {
      for (const key of keys) {
        try {
          const { payload } = await jwtDecrypt(sealed, key, {
            audience: purpose,
            requiredClaims: ['exp'],
            keyManagementAlgorithms: [KEY_MANAGEMENT],
            contentEncryptionAlgorithms: [ENCRYPTION],
          });
          const data = schema.safeParse(payload['data']);
          return data.success ? data.data : undefined;
        } catch (error) {
          if (!(error instanceof errors.JOSEError)) throw error;
          // Another key may still open it; any other reason is final.
          if (!(error instanceof errors.JWEDecryptionFailed)) return undefined;
        }
      }
      return undefined;
    },
  };
}
