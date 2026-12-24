// SPDX-License-Identifier: Apache-2.0
// TOTP second factor for the interaction API (B1.16). The seed is generated here, handed to the
// database layer (which encrypts it) and shown to the user once; codes are checked by the
// database layer under the per-user attempt limit and replay protection.

import { base32Encode, generateTotpSecret, totpUri } from '@vrata/crypto';

type AttemptResult =
  | { readonly ok: true; readonly enrolled: boolean }
  | {
      readonly ok: false;
      readonly reason: 'invalid_code' | 'rate_limited' | 'not_enrolled' | 'revoked';
    };

export interface TotpDeps {
  /** `signedInAt`: `loginTs` of the session; a revoked sign-in binds no factor (SEC-AUTH-07). */
  start(
    realmId: string,
    userId: string,
    secret: Uint8Array,
    signedInAt: number,
  ): Promise<{ readonly ok: boolean }>;
  attempt(
    realmId: string,
    userId: string,
    code: string,
    signedInAt: number,
    request: { readonly ip?: string; readonly userAgent?: string },
  ): Promise<AttemptResult>;
  /** What the authenticator app shows next to the code: the user's e-mail. */
  accountLabel(realmId: string, userId: string): Promise<string | undefined>;
}

export interface TotpService {
  enroll(
    realmId: string,
    realmSlug: string,
    userId: string,
    signedInAt: number,
  ): Promise<
    { readonly ok: true; readonly secret: string; readonly uri: string } | { readonly ok: false }
  >;
  attempt: TotpDeps['attempt'];
}

export function createTotpService(deps: TotpDeps): TotpService {
  return {
    async enroll(realmId, realmSlug, userId, signedInAt) {
      const secret = generateTotpSecret();
      const started = await deps.start(realmId, userId, secret, signedInAt);
      if (!started.ok) return { ok: false };
      const label = (await deps.accountLabel(realmId, userId)) ?? userId;
      return {
        ok: true,
        secret: base32Encode(secret),
        uri: totpUri({ secret, issuer: `Vrata ${realmSlug}`, account: label }),
      };
    },
    attempt: (realmId, userId, code, signedInAt, request) =>
      deps.attempt(realmId, userId, code, signedInAt, request),
  };
}
