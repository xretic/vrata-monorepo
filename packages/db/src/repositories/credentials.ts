// SPDX-License-Identifier: Apache-2.0
// Password sign-in data (B1.11). The idp verifies the PHC string with @vrata/crypto; this module
// only reads and rehashes. Unknown e-mail and "no password" look the same to the caller.

import { and, eq } from 'drizzle-orm';
import { passwordCredentials, users } from '../schema/index.js';
import type { Database } from './audit.js';

export interface PasswordLogin {
  readonly userId: string;
  readonly hash: string;
  readonly active: boolean;
}

/** The user of the realm with this e-mail (case-insensitive, citext) and their password hash. */
export async function findPasswordLogin(
  db: Database,
  realmId: string,
  email: string,
): Promise<PasswordLogin | undefined> {
  const [row] = await db
    .select({ userId: users.id, hash: passwordCredentials.hash, status: users.status })
    .from(users)
    .innerJoin(passwordCredentials, eq(passwordCredentials.userId, users.id))
    .where(and(eq(users.realmId, realmId), eq(users.email, email)))
    .limit(1);
  if (row === undefined) return undefined;
  return { userId: row.userId, hash: row.hash, active: row.status === 'active' };
}

/**
 * SEC-AUTH-01: replaces a hash made with outdated parameters after a successful login. Only if
 * the stored hash is still the one the login checked: a password reset that committed in the
 * meantime must not be overwritten with the old password (SEC-AUTH-07).
 */
export async function updatePasswordHash(
  db: Database,
  userId: string,
  checkedHash: string,
  hash: string,
): Promise<void> {
  await db
    .update(passwordCredentials)
    .set({ hash, updatedAt: new Date() })
    .where(and(eq(passwordCredentials.userId, userId), eq(passwordCredentials.hash, checkedHash)));
}

/** Records a successful sign-in. */
export async function recordLogin(db: Database, realmId: string, userId: string): Promise<void> {
  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(and(eq(users.realmId, realmId), eq(users.id, userId)));
}
