// SPDX-License-Identifier: Apache-2.0
// Storage for `oidc-provider` models (sessions, grants, codes, tokens) in `oidc_payloads`
// (B1.6). Implements the adapter interface of oidc-provider 9; the semantics follow its
// reference MemoryAdapter, and test/oidc-payloads.test.ts runs one contract suite against both.
// Every query is scoped by realm: a token issued in one realm is never found by another.

import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { oidcPayloads } from '../schema/index.js';
import type { Database } from './audit.js';

export type OidcPayload = Record<string, unknown>;

/** The adapter interface `oidc-provider` expects for each model. */
export interface OidcAdapter {
  upsert(id: string, payload: OidcPayload, expiresIn: number): Promise<void>;
  find(id: string): Promise<OidcPayload | undefined>;
  findByUid(uid: string): Promise<OidcPayload | undefined>;
  findByUserCode(userCode: string): Promise<OidcPayload | undefined>;
  consume(id: string): Promise<void>;
  destroy(id: string): Promise<void>;
  revokeByGrantId(grantId: string): Promise<void>;
}

/** Models whose rows belong to a grant and go when the grant is revoked (as upstream). */
const GRANTABLE = [
  'AccessToken',
  'AuthorizationCode',
  'RefreshToken',
  'DeviceCode',
  'BackchannelAuthenticationRequest',
  'PreAuthorizedCode',
];

/**
 * `consume` found nothing left to consume: another request consumed (or removed) the record
 * between oidc-provider's check and this call. SEC-PROT-04/05: the record's grant is already
 * revoked when this is thrown, exactly as when oidc-provider sees a reused code or token.
 */
export class AlreadyConsumedError extends Error {
  constructor(readonly model: string) {
    super(`oidc_payloads: ${model} was already consumed`);
    this.name = 'AlreadyConsumedError';
  }
}

/** DB JSON is validated on the way out (rule 3): a payload is always a JSON object. */
const payloadSchema = z.record(z.string(), z.unknown());

function optionalString(payload: OidcPayload, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' ? value : null;
}

export interface OidcPayloadStoreOptions {
  /** Milliseconds since the epoch; injected in tests. */
  readonly now?: () => number;
}

export function createOidcPayloadStore(
  db: Database,
  realmId: string,
  model: string,
  options: OidcPayloadStoreOptions = {},
): OidcAdapter {
  const now = options.now ?? Date.now;
  const row = (id: string) =>
    and(eq(oidcPayloads.realmId, realmId), eq(oidcPayloads.type, model), eq(oidcPayloads.id, id));

  async function findWhere(condition: ReturnType<typeof eq>): Promise<OidcPayload | undefined> {
    const [found] = await db
      .select({ payload: oidcPayloads.payload })
      .from(oidcPayloads)
      .where(
        and(
          eq(oidcPayloads.realmId, realmId),
          eq(oidcPayloads.type, model),
          condition,
          gt(oidcPayloads.expiresAt, new Date(now())),
        ),
      )
      .limit(1);
    return found === undefined ? undefined : payloadSchema.parse(found.payload);
  }

  async function revokeByGrantId(grantId: string): Promise<void> {
    await db
      .delete(oidcPayloads)
      .where(
        and(
          eq(oidcPayloads.realmId, realmId),
          eq(oidcPayloads.grantId, grantId),
          inArray(oidcPayloads.type, GRANTABLE),
        ),
      );
  }

  /**
   * What oidc-provider does on reuse (helpers/revoke.js): the grant itself and every token of it.
   * Without the Grant row, tokens the winning request saves afterwards are refused too.
   */
  async function revokeGrant(grantId: string): Promise<void> {
    await db
      .delete(oidcPayloads)
      .where(
        and(
          eq(oidcPayloads.realmId, realmId),
          or(
            and(eq(oidcPayloads.grantId, grantId), inArray(oidcPayloads.type, GRANTABLE)),
            and(eq(oidcPayloads.type, 'Grant'), eq(oidcPayloads.id, grantId)),
          ),
        ),
      );
  }

  return {
    async upsert(id, payload, expiresIn) {
      // Everything expires: a model without a TTL is a configuration error, not "forever".
      if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
        throw new TypeError(`oidc_payloads: ${model} needs a positive expiresIn`);
      }
      const checked = payloadSchema.parse(payload);
      const consumed = checked['consumed'];
      const values = {
        payload: checked,
        grantId: optionalString(checked, 'grantId'),
        uid: optionalString(checked, 'uid'),
        userCode: optionalString(checked, 'userCode'),
        expiresAt: new Date(now() + expiresIn * 1000),
        consumedAt: typeof consumed === 'number' ? new Date(consumed * 1000) : null,
      };
      await db
        .insert(oidcPayloads)
        .values({ realmId, type: model, id, ...values })
        .onConflictDoUpdate({
          target: [oidcPayloads.realmId, oidcPayloads.type, oidcPayloads.id],
          set: values,
        });
    },

    find: (id) => findWhere(eq(oidcPayloads.id, id)),
    findByUid: (uid) => findWhere(eq(oidcPayloads.uid, uid)),
    findByUserCode: (userCode) => findWhere(eq(oidcPayloads.userCode, userCode)),

    async consume(id) {
      const epochSeconds = Math.floor(now() / 1000);
      // Only one caller wins: oidc-provider checks `consumed` first and consumes later, so two
      // parallel requests with the same code or refresh token both pass its check.
      const [won] = await db
        .update(oidcPayloads)
        .set({
          consumedAt: new Date(epochSeconds * 1000),
          payload: sql`${oidcPayloads.payload} || jsonb_build_object('consumed', ${epochSeconds}::bigint)`,
        })
        .where(and(row(id), isNull(oidcPayloads.consumedAt)))
        .returning({ id: oidcPayloads.id });
      if (won !== undefined) return;
      const [lost] = await db
        .select({ grantId: oidcPayloads.grantId })
        .from(oidcPayloads)
        .where(row(id))
        .limit(1);
      if (lost?.grantId != null) await revokeGrant(lost.grantId);
      throw new AlreadyConsumedError(model);
    },

    async destroy(id) {
      await db.delete(oidcPayloads).where(row(id));
    },

    revokeByGrantId,
  };
}
