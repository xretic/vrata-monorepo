// SPDX-License-Identifier: Apache-2.0
// Emergency revocation of signing keys (B1.8, threat A21, docs/security/signing-key-compromise.md).
// Unlike a rotation there is no grace period: the key leaves the JWKS and what it signed is void.
// Run by the operator's CLI as vrata_admin, which never sees private keys and changes keys only
// through vrata.revoke_signing_keys (migration 0012).

import { sql } from 'drizzle-orm';
import type { SigningKeyInfo } from '@vrata/domain';
import { z } from 'zod';
import type { Database } from './audit.js';
import { withEvents } from './outbox.js';
import { findRealmBySlug } from './realms.js';
import { signingKeyInfos } from './signing-keys.js';

export type RevocationResult =
  | {
      readonly ok: true;
      readonly revoked: readonly string[];
      /** Keys that were published already and sign from now on. */
      readonly activated: readonly string[];
    }
  | { readonly ok: false; readonly reason: 'unknown_realm' | 'unknown_key' };

const changes = z.object({
  rows: z.array(z.object({ key_id: z.string(), change: z.enum(['revoked', 'activated']) })),
});

/** The keys of a realm, without any key material; undefined for an unknown realm. */
export async function listSigningKeys(
  db: Database,
  realmSlug: string,
): Promise<readonly SigningKeyInfo[] | undefined> {
  const realm = await findRealmBySlug(db, realmSlug);
  return realm === undefined ? undefined : signingKeyInfos(db, realm.id);
}

/**
 * Revokes one key, or all keys the realm has now. Audited in the realm, also when the key does not
 * exist. Every idp and admin-api instance follows within its cache time, at most a minute.
 */
export async function revokeSigningKeys(
  db: Database,
  realmSlug: string,
  selection: { readonly kid: string } | 'all',
): Promise<RevocationResult> {
  const realm = await findRealmBySlug(db, realmSlug);
  if (realm === undefined) return { ok: false, reason: 'unknown_realm' };
  return withEvents<RevocationResult>(db, async (tx) => {
    const known = (await signingKeyInfos(tx, realm.id)).map((key) => key.kid);
    const kids = selection === 'all' ? known : known.filter((kid) => kid === selection.kid);
    const audit = (outcome: 'success' | 'failure', details: Record<string, unknown>) => ({
      realmId: realm.id,
      actorType: 'system' as const,
      actorId: 'cli',
      action: 'signing_key.revoked',
      targetType: 'signing_key',
      ...(selection === 'all' ? {} : { targetId: selection.kid.slice(0, 200) }),
      outcome,
      details,
    });
    if (kids.length === 0) {
      return {
        result: { ok: false, reason: 'unknown_key' },
        audit: audit('failure', { reason: 'unknown_key' }),
        events: [],
      };
    }
    const list = sql.join(
      kids.map((kid) => sql`${kid}`),
      sql`, `,
    );
    const answer: unknown = await tx.execute(
      sql`select key_id, change from vrata.revoke_signing_keys(${realm.id}::uuid, array[${list}]::text[])`,
    );
    const { rows: done } = changes.parse(answer);
    const of = (change: 'revoked' | 'activated') =>
      done.filter((row) => row.change === change).map((row) => row.key_id);
    const [revoked, activated] = [of('revoked'), of('activated')];
    return {
      result: { ok: true, revoked, activated },
      audit: audit('success', { revoked, activated }),
      events: [],
    };
  });
}
