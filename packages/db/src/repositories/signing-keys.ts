// SPDX-License-Identifier: Apache-2.0
// Signing keys per realm (B1.8). The idp generates and loads keys (private JWKs are
// envelope-encrypted with AAD = signing_keys/private_jwk_enc/kid and decrypted only there); the
// worker applies the rotation plan from @vrata/domain without ever reading private material.

import {
  decrypt,
  encrypt,
  generateSigningKey,
  type GeneratedSigningKey,
  type Jwk,
  type Keyring,
} from '@vrata/crypto';
import {
  DEFAULT_ROTATION_POLICY,
  SIGNING_ALGORITHMS,
  keysToGenerate,
  planRotation,
  type RotationAction,
  type RotationPolicy,
  type SigningAlgorithm,
  type SigningKeyInfo,
} from '@vrata/domain';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { realms, signingKeys } from '../schema/index.js';
import type { Database } from './audit.js';

const jwkSchema = z.record(z.string(), z.string());
const stateSchema = z.enum(['next', 'active', 'retired']);
const algSchema = z.enum(['RS256', 'ES256']);

export const signingKeyAad = (kid: string) => ({
  table: 'signing_keys',
  column: 'private_jwk_enc',
  rowId: kid,
});

/** The columns the worker may read: never private_jwk_enc. */
export async function signingKeyInfos(db: Database, realmId: string): Promise<SigningKeyInfo[]> {
  const rows = await db
    .select({
      kid: signingKeys.kid,
      alg: signingKeys.alg,
      state: signingKeys.state,
      createdAt: signingKeys.createdAt,
      activatedAt: signingKeys.activatedAt,
      retiredAt: signingKeys.retiredAt,
    })
    .from(signingKeys)
    .where(eq(signingKeys.realmId, realmId))
    .orderBy(asc(signingKeys.createdAt));
  return rows.map((row) => ({
    ...row,
    alg: algSchema.parse(row.alg),
    state: stateSchema.parse(row.state),
  }));
}

export interface EnsureKeysOptions {
  readonly now?: Date;
  readonly algorithms?: readonly SigningAlgorithm[];
  /** Injected in tests (RSA-3072 generation is slow). */
  readonly generate?: (alg: SigningAlgorithm) => Promise<GeneratedSigningKey>;
}

/**
 * idp: makes sure every algorithm has an active and a next key, generating what is missing.
 * Safe with several idp instances: the one-active / one-next indexes turn a concurrent
 * duplicate into a no-op. Returns the kids it stored.
 */
export async function ensureSigningKeys(
  db: Database,
  keyring: Keyring,
  realmId: string,
  options: EnsureKeysOptions = {},
): Promise<string[]> {
  const now = options.now ?? new Date();
  const generate = options.generate ?? generateSigningKey;
  const stored: string[] = [];
  const plan = keysToGenerate(
    await signingKeyInfos(db, realmId),
    options.algorithms ?? SIGNING_ALGORITHMS,
  );
  for (const { alg, state } of plan) {
    const key = await generate(alg);
    const inserted = await db
      .insert(signingKeys)
      .values({
        kid: key.kid,
        realmId,
        alg: key.alg,
        privateJwkEnc: encrypt(
          keyring,
          new TextEncoder().encode(JSON.stringify(key.privateJwk)),
          signingKeyAad(key.kid),
        ),
        publicJwk: key.publicJwk,
        state,
        createdAt: now,
        activatedAt: state === 'active' ? now : null,
      })
      .onConflictDoNothing()
      .returning({ kid: signingKeys.kid });
    stored.push(...inserted.map((row) => row.kid));
  }
  return stored;
}

export interface RealmSigningKeys {
  /**
   * Private JWKs for `oidc-provider`'s `jwks`: active keys first (the provider signs with the
   * first key of each algorithm), then next and retired keys, which are only published.
   */
  readonly privateJwks: readonly Jwk[];
  /** The public JWKS: every key a client may meet (SEC-PROT-08 algorithms only). */
  readonly publicJwks: readonly Jwk[];
}

const STATE_ORDER: Readonly<Record<string, number>> = { active: 0, next: 1, retired: 2 };

/** idp: loads and decrypts a realm's keys. A key whose plaintext kid differs is refused. */
export async function loadSigningKeys(
  db: Database,
  keyring: Keyring,
  realmId: string,
): Promise<RealmSigningKeys> {
  const rows = await db
    .select({
      kid: signingKeys.kid,
      state: signingKeys.state,
      privateJwkEnc: signingKeys.privateJwkEnc,
      publicJwk: signingKeys.publicJwk,
    })
    .from(signingKeys)
    .where(eq(signingKeys.realmId, realmId))
    .orderBy(asc(signingKeys.createdAt));
  rows.sort((a, b) => (STATE_ORDER[a.state] ?? 3) - (STATE_ORDER[b.state] ?? 3));
  const privateJwks = rows.map((row) => {
    const jwk = jwkSchema.parse(
      JSON.parse(
        new TextDecoder().decode(decrypt(keyring, row.privateJwkEnc, signingKeyAad(row.kid))),
      ),
    );
    if (jwk['kid'] !== row.kid) throw new Error(`signing key ${row.kid}: kid mismatch`);
    return Object.freeze(jwk);
  });
  const publicJwks = rows.map((row) => Object.freeze(jwkSchema.parse(row.publicJwk)));
  return Object.freeze({
    privateJwks: Object.freeze(privateJwks),
    publicJwks: Object.freeze(publicJwks),
  });
}

/** worker: applies the rotation plan due at `now` for one realm, in one transaction. */
export async function rotateSigningKeys(
  db: Database,
  realmId: string,
  now: Date = new Date(),
  policy: RotationPolicy = DEFAULT_ROTATION_POLICY,
): Promise<RotationAction[]> {
  return db.transaction(async (tx) => {
    const plan = planRotation(await signingKeyInfos(tx, realmId), now, policy);
    for (const step of plan) {
      const where = and(eq(signingKeys.realmId, realmId), eq(signingKeys.kid, step.kid));
      if (step.action === 'retire') {
        await tx.update(signingKeys).set({ state: 'retired', retiredAt: now }).where(where);
      } else if (step.action === 'promote') {
        await tx.update(signingKeys).set({ state: 'active', activatedAt: now }).where(where);
      } else {
        await tx.delete(signingKeys).where(where);
      }
    }
    return plan;
  });
}

/**
 * worker: rotation for every realm (the scheduled job, B1.18). A realm that fails does not keep
 * the others from rotating; the job still fails afterwards, so the problem is seen.
 */
export async function rotateAllSigningKeys(
  db: Database,
  now: Date = new Date(),
  policy: RotationPolicy = DEFAULT_ROTATION_POLICY,
): Promise<{ readonly realmId: string; readonly actions: RotationAction[] }[]> {
  const all = await db.select({ id: realms.id }).from(realms);
  const results = [];
  const errors: unknown[] = [];
  for (const realm of all) {
    try {
      results.push({
        realmId: realm.id,
        actions: await rotateSigningKeys(db, realm.id, now, policy),
      });
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, `key rotation failed for ${String(errors.length)} realm(s)`);
  }
  return results;
}

/**
 * admin-api (B1.19): the public JWKs of a realm by slug, to verify the tokens it issued. Never
 * touches private material; retired keys stay until the worker deletes them, so tokens signed
 * just before a rotation still verify.
 */
export async function loadPublicSigningKeys(
  db: Database,
  realmSlug: string,
): Promise<readonly Jwk[]> {
  const rows = await db
    .select({ publicJwk: signingKeys.publicJwk })
    .from(signingKeys)
    .innerJoin(realms, eq(realms.id, signingKeys.realmId))
    .where(eq(realms.slug, realmSlug))
    .orderBy(asc(signingKeys.createdAt));
  return Object.freeze(rows.map((row) => Object.freeze(jwkSchema.parse(row.publicJwk))));
}
