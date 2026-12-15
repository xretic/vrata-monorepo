// SPDX-License-Identifier: Apache-2.0
// What the OpenID Provider needs to know about a user (B1.9): identity claims for active
// accounts of one realm. Disabled or unknown users are indistinguishable (both undefined).

import { and, eq } from 'drizzle-orm';
import { users } from '../schema/index.js';
import type { Database } from './audit.js';

export interface AccountClaims {
  readonly id: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly displayName: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function findAccount(
  db: Database,
  realmId: string,
  userId: string,
): Promise<AccountClaims | undefined> {
  // `sub` values come from tokens and sessions; anything that is not a UUID cannot be a user.
  if (!UUID.test(userId)) return undefined;
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      displayName: users.displayName,
    })
    .from(users)
    .where(and(eq(users.realmId, realmId), eq(users.id, userId), eq(users.status, 'active')))
    .limit(1);
  if (row === undefined) return undefined;
  return {
    id: row.id,
    email: row.email,
    emailVerified: row.emailVerifiedAt !== null,
    displayName: row.displayName,
  };
}
