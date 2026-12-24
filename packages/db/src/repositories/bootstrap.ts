// SPDX-License-Identifier: Apache-2.0
// First administrator (B1.21, SEC-AUTH-11). There is no default account: `vrata admin
// bootstrap --email` creates the `system` realm if needed, the fixed admin roles, an owner
// without password and a one-time 24-hour link. The link sets the password through the idp's
// password reset; the system realm then forces TOTP enrollment at the first sign-in.

import { randomToken, sha256 } from '@vrata/crypto';
import { and, eq, sql } from 'drizzle-orm';
import { passwordCredentials, realms, roles, userRoles, users } from '../schema/index.js';
import { ADMIN_ROLES } from './admins.js';
import type { AuditEventInput, Database } from './audit.js';
import { withEvents } from './outbox.js';

export type BootstrapResult =
  | {
      readonly ok: true;
      readonly userId: string;
      /** Raw token for the link; only its hash is stored. Print it, never log it. */
      readonly token: string;
      /** True when an unfinished bootstrap for the same e-mail got a new link. */
      readonly reissued: boolean;
    }
  /** An owner who has set a password exists, or another bootstrap is pending for another e-mail. */
  | { readonly ok: false; readonly reason: 'owner_exists' | 'email_in_use' };

const LOCK = 'vrata.admin_bootstrap';

/** The realm of the administrators (ADR-0010). */
export const SYSTEM_REALM = Object.freeze({
  slug: 'system',
  displayName: 'System',
  settings: { mfa: { required: true } },
});

function audit(
  outcome: 'success' | 'failure',
  realmId: string,
  details: Record<string, unknown>,
  userId?: string,
): AuditEventInput {
  return {
    realmId,
    actorType: 'system',
    actorId: 'cli',
    action: 'admin.bootstrap',
    ...(userId === undefined ? {} : { targetType: 'user', targetId: userId }),
    outcome,
    details,
  };
}

/** Must run as vrata_admin (its search_path makes e-mail comparison case-insensitive). */
export async function bootstrapOwner(db: Database, email: string): Promise<BootstrapResult> {
  return withEvents<BootstrapResult>(db, async (tx) => {
    // Two operators running the command at once: the second waits, then sees the first owner.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${LOCK}, 0))`);
    await tx.insert(realms).values(SYSTEM_REALM).onConflictDoNothing({ target: realms.slug });
    const [realm] = await tx
      .select({ id: realms.id })
      .from(realms)
      .where(eq(realms.slug, SYSTEM_REALM.slug));
    if (realm === undefined) throw new Error('system realm missing after insert');
    await tx
      .insert(roles)
      .values(ADMIN_ROLES.map((name) => ({ realmId: realm.id, name })))
      .onConflictDoNothing({ target: [roles.realmId, roles.name] });

    const hasPassword = sql<boolean>`exists (select 1 from ${passwordCredentials} where ${passwordCredentials.realmId} = ${users.realmId} and ${passwordCredentials.userId} = ${users.id})`;
    const owners = await tx
      .select({ id: users.id, email: users.email, hasPassword })
      .from(userRoles)
      .innerJoin(users, and(eq(users.id, userRoles.userId), eq(users.realmId, userRoles.realmId)))
      .innerJoin(roles, and(eq(roles.id, userRoles.roleId), eq(roles.realmId, userRoles.realmId)))
      .where(
        // A disabled owner can neither sign in nor enable anyone: only active ones count, so the
        // operator can recover when the last one is gone.
        and(eq(userRoles.realmId, realm.id), eq(roles.name, 'owner'), eq(users.status, 'active')),
      );
    const [existing] = await tx
      .select({ id: users.id, status: users.status, hasPassword })
      .from(users)
      .where(and(eq(users.realmId, realm.id), sql`${users.email} = ${email}`));

    const pendingSame = owners.find((owner) => owner.id === existing?.id && !owner.hasPassword);
    const refusal =
      owners.some((owner) => owner.hasPassword) || (owners.length > 0 && pendingSame === undefined)
        ? ('owner_exists' as const)
        : existing !== undefined && (existing.hasPassword || existing.status !== 'active')
          ? ('email_in_use' as const)
          : undefined;
    if (refusal !== undefined) {
      return {
        result: { ok: false, reason: refusal },
        audit: audit('failure', realm.id, { reason: refusal }),
        events: [],
      };
    }

    let userId = existing?.id;
    const created = userId === undefined;
    if (userId === undefined) {
      const [row] = await tx
        .insert(users)
        .values({ realmId: realm.id, email })
        .returning({ id: users.id });
      if (row === undefined) throw new Error('user insert returned nothing');
      userId = row.id;
    }
    const [owner] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.realmId, realm.id), eq(roles.name, 'owner')));
    if (owner === undefined) throw new Error('owner role missing after insert');
    await tx
      .insert(userRoles)
      .values({ realmId: realm.id, userId, roleId: owner.id })
      .onConflictDoNothing();
    const token = randomToken();
    await tx.execute(
      sql`select vrata.issue_admin_enrollment_token(${userId}::uuid, ${Buffer.from(sha256(token))})`,
    );
    const reissued = pendingSame !== undefined;
    return {
      result: { ok: true, userId, token, reissued },
      audit: audit('success', realm.id, { reissued }, userId),
      events: created ? [{ type: 'user.created', payload: { userId } }] : [],
    };
  });
}
