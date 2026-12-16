// SPDX-License-Identifier: Apache-2.0
// Test helper: an ES256 key of a fake `system` realm and a signer for admin access tokens.
// Imported by tests only.

import { generateSigningKey, randomToken } from '@vrata/crypto';
import { importJWK, SignJWT, type JWTPayload } from 'jose';

export const ISSUER = 'https://auth.example.test/realms/system';
export const ADMIN_ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

export async function testKey() {
  const key = await generateSigningKey('ES256');
  const privateKey = await importJWK({ ...key.privateJwk }, 'ES256');
  return {
    publicJwk: key.publicJwk,
    /** Signs an admin access token; `claims` and `header` override the valid defaults. */
    sign(claims: JWTPayload = {}, header: Record<string, string> = {}) {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({
        iss: ISSUER,
        aud: 'vrata-admin-api',
        sub: ADMIN_ID,
        jti: randomToken(),
        iat: now,
        exp: now + 300,
        client_id: 'console',
        scope: 'admin',
        acr: 'vrata:loa:2',
        amr: ['pwd', 'otp'],
        ...claims,
      })
        .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid: key.kid, ...header })
        .sign(privateKey);
    },
  };
}
