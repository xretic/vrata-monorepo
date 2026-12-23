// SPDX-License-Identifier: Apache-2.0
// Who an e-mail goes to (B1.17). Events carry only the user's ID, so the worker looks up the
// address at the moment it sends: a changed address or a disabled account counts at once.

import { and, eq } from 'drizzle-orm';
import { realms, users } from '../schema/index.js';
import type { Database } from './audit.js';
import type { RealmRef } from './realms.js';

export interface MailRecipient {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly active: boolean;
  readonly realm: RealmRef;
}

/** Undefined when the realm has no such user (any more). */
export async function findMailRecipient(
  db: Database,
  realmId: string,
  userId: string,
): Promise<MailRecipient | undefined> {
  const [row] = await db
    .select({
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      status: users.status,
      realm: {
        id: realms.id,
        slug: realms.slug,
        displayName: realms.displayName,
        settings: realms.settings,
      },
    })
    .from(users)
    .innerJoin(realms, eq(realms.id, users.realmId))
    .where(and(eq(users.realmId, realmId), eq(users.id, userId)))
    .limit(1);
  if (row === undefined) return undefined;
  return {
    email: row.email,
    emailVerified: row.emailVerifiedAt !== null,
    active: row.status === 'active',
    realm: row.realm,
  };
}
