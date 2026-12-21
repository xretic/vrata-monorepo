// SPDX-License-Identifier: Apache-2.0
// Verification of admin access tokens (B1.19, docs/architecture/services.md#appsadmin-api).
// Only JWT access tokens of the `system` realm for `vrata-admin-api` pass: signature with the
// realm's public keys (ES256 only, what the idp signs them with), `typ: at+jwt`, `iss`, `aud`,
// `exp`. jose does the JOSE work; this file only decides what is acceptable.

import {
  createLocalJWKSet,
  errors,
  jwtVerify,
  type JWK,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';

const ADMIN_AUDIENCE = 'vrata-admin-api';
export const ADMIN_SCOPE = 'admin';
/** `acr` of a session that passed a second factor (docs/architecture/mfa.md). */
export const ACR_MFA = 'vrata:loa:2';

/** A bearer token longer than this is refused before any parsing. */
const MAX_TOKEN_LENGTH = 8_192;

export interface AdminClaims {
  readonly sub: string;
  readonly clientId: string;
  readonly scopes: readonly string[];
  readonly acr: string | undefined;
  readonly amr: readonly string[];
}

export type TokenCheck =
  { readonly ok: true; readonly claims: AdminClaims } | { readonly ok: false };

export interface TokenVerifierOptions {
  /** `${VRATA_PUBLIC_AUTH_URL}/realms/system` (AdminApiConfig.adminIssuer). */
  readonly issuer: string;
  /** Public JWKs of the system realm (loadPublicSigningKeys). */
  loadKeys(): Promise<readonly Readonly<Record<string, string>>[]>;
  readonly now?: () => Date;
  /** How long loaded keys are trusted before they are read again. */
  readonly cacheMs?: number;
  /** An unknown `kid` reloads the keys at most this often (no lookup storm from forged kids). */
  readonly reloadCooldownMs?: number;
}

function stringClaim(payload: JWTPayload, name: string): string | undefined {
  const value = payload[name];
  return typeof value === 'string' ? value : undefined;
}

function claimsOf(payload: JWTPayload): AdminClaims | undefined {
  const clientId = stringClaim(payload, 'client_id');
  const scope = stringClaim(payload, 'scope');
  const rawAmr: unknown = payload['amr'];
  const amr: string[] = [];
  if (rawAmr !== undefined) {
    if (!Array.isArray(rawAmr)) return undefined;
    for (const item of rawAmr as unknown[]) {
      if (typeof item !== 'string') return undefined;
      amr.push(item);
    }
  }
  if (payload.sub === undefined || clientId === undefined || scope === undefined) return undefined;
  // A token for a client itself (client_credentials: sub = client_id) is no administrator, even
  // if an admin named a client after a user ID.
  if (payload.sub === clientId) return undefined;
  return {
    sub: payload.sub,
    clientId,
    scopes: scope.split(' ').filter(Boolean),
    acr: stringClaim(payload, 'acr'),
    amr,
  };
}

export function createAdminTokenVerifier(options: TokenVerifierOptions) {
  const now = options.now ?? (() => new Date());
  const cacheMs = options.cacheMs ?? 60_000;
  const cooldownMs = options.reloadCooldownMs ?? 30_000;
  let keys: { readonly set: ReturnType<typeof createLocalJWKSet>; readonly at: number } | undefined;
  let lastLoad = Number.NEGATIVE_INFINITY;

  async function load(): Promise<ReturnType<typeof createLocalJWKSet>> {
    lastLoad = now().getTime();
    const jwks = await options.loadKeys();
    const set = createLocalJWKSet({ keys: jwks.map((jwk): JWK => ({ ...jwk })) });
    keys = { set, at: lastLoad };
    return set;
  }

  async function current(): Promise<ReturnType<typeof createLocalJWKSet>> {
    if (keys === undefined || now().getTime() - keys.at >= cacheMs) return load();
    return keys.set;
  }

  const resolveKey: JWTVerifyGetKey = async (header, token) => {
    try {
      return await (
        await current()
      )(header, token);
    } catch (error) {
      // A key rotated in since the last load: reload once, unless that just happened.
      if (error instanceof errors.JWKSNoMatchingKey && now().getTime() - lastLoad >= cooldownMs) {
        return (await load())(header, token);
      }
      throw error;
    }
  };

  return async function verify(token: string): Promise<TokenCheck> {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return { ok: false };
    try {
      const { payload } = await jwtVerify(token, resolveKey, {
        issuer: options.issuer,
        audience: ADMIN_AUDIENCE,
        algorithms: ['ES256'],
        typ: 'at+jwt',
        requiredClaims: ['sub', 'exp', 'iat', 'jti', 'client_id', 'scope'],
        currentDate: now(),
      });
      const claims = claimsOf(payload);
      return claims === undefined ? { ok: false } : { ok: true, claims };
    } catch (error) {
      // Every JOSE failure (signature, claims, format, unknown key) is the same refusal; anything
      // else (the key store is down) is an infrastructure error.
      if (error instanceof errors.JOSEError) return { ok: false };
      throw error;
    }
  };
}
