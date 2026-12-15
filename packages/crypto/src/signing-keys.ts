// SPDX-License-Identifier: Apache-2.0
// Signing key pairs for the OpenID Provider (B1.8). Keys are generated here and handed out as
// JWKs; storage (envelope-encrypted) and the rotation lifecycle live in @vrata/db and
// @vrata/domain. The `kid` is the RFC 7638 JWK thumbprint, so it cannot drift from the key.

import { createHash, generateKeyPair, type KeyObject } from 'node:crypto';
import { promisify } from 'node:util';
import { SIGNING_KEYS } from './params.js';

export type SigningAlgorithm = (typeof SIGNING_KEYS.algorithms)[number];

/** A JWK as published or loaded into the provider: string members only. */
export type Jwk = Readonly<Record<string, string>>;

export interface GeneratedSigningKey {
  readonly kid: string;
  readonly alg: SigningAlgorithm;
  /** Contains private members: encrypt before storing, never log. */
  readonly privateJwk: Jwk;
  readonly publicJwk: Jwk;
}

const generate = promisify(generateKeyPair);

/** Members of each key type that define the key (RFC 7638 §3.2), in lexicographic order. */
const THUMBPRINT_MEMBERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['RSA', ['e', 'kty', 'n']],
  ['EC', ['crv', 'kty', 'x', 'y']],
]);

/** Node exports RSA and EC keys as JWKs whose members are all strings. */
function stringMembers(key: KeyObject): Record<string, string> {
  return Object.fromEntries(
    Object.entries(key.export({ format: 'jwk' })).map(([name, value]) => [name, String(value)]),
  );
}

/** RFC 7638 thumbprint (SHA-256, base64url) of an RSA or EC public key. */
export function jwkThumbprint(jwk: Jwk): string {
  const kty = jwk['kty'];
  // A Map, not an object: `kty: "toString"` must not find an inherited member.
  const members = THUMBPRINT_MEMBERS.get(kty ?? '');
  if (members === undefined) throw new TypeError('jwkThumbprint: kty must be RSA or EC');
  const canonical: Record<string, string> = {};
  for (const name of members) {
    const value = jwk[name];
    if (value === undefined) throw new TypeError(`jwkThumbprint: missing member ${name}`);
    canonical[name] = value;
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('base64url');
}

async function keyPair(
  alg: SigningAlgorithm,
): Promise<{ privateKey: KeyObject; publicKey: KeyObject }> {
  if (alg === 'RS256') {
    return generate('rsa', {
      modulusLength: SIGNING_KEYS.rsaModulusBits,
      publicExponent: SIGNING_KEYS.rsaPublicExponent,
    });
  }
  return generate('ec', { namedCurve: SIGNING_KEYS.ecCurve });
}

/** Generates a fresh signing key pair for `alg` (RS256 or ES256 only, SEC-PROT-08). */
export async function generateSigningKey(alg: SigningAlgorithm): Promise<GeneratedSigningKey> {
  if (!SIGNING_KEYS.algorithms.includes(alg)) {
    throw new TypeError('generateSigningKey: alg must be RS256 or ES256');
  }
  const { privateKey, publicKey } = await keyPair(alg);
  const publicMembers = stringMembers(publicKey);
  const kid = jwkThumbprint(publicMembers);
  const labels = { kid, alg, use: 'sig' };
  return Object.freeze({
    kid,
    alg,
    privateJwk: Object.freeze({
      ...stringMembers(privateKey),
      ...labels,
    }),
    publicJwk: Object.freeze({ ...publicMembers, ...labels }),
  });
}
