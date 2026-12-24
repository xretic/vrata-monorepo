// SPDX-License-Identifier: Apache-2.0
// One-time e-mail tokens (SEC-AUTH-06, ADR-0017 §4). The worker mints them while sending the
// mail; the idp redeems them. Only SHA-256 of a token is stored; the raw token exists only in
// the worker's memory and in the e-mail.

import { randomToken, sha256 } from '@vrata/crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { emailTokens } from '../schema/index.js';
import type { Database } from './audit.js';

export type EmailTokenPurpose = 'verify_email' | 'reset_password';

/** SEC-AUTH-06: 24 h for verification, 30 min for password reset. */
export const EMAIL_TOKEN_TTL_MS: Readonly<Record<EmailTokenPurpose, number>> = Object.freeze({
  verify_email: 24 * 60 * 60 * 1000,
  reset_password: 30 * 60 * 1000,
});

/** randomToken() of 32 bytes is 43 base64url characters. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/**
 * Mints a token for `userId` and returns the raw value for the e-mail. In one transaction it
 * deletes the user's older tokens of the same purpose, so only the newest link works. The lock is
 * for two workers that mint for one user at once: neither would see, and delete, the other's row.
 */
export async function mintEmailToken(
  db: Database,
  realmId: string,
  userId: string,
  purpose: EmailTokenPurpose,
  now: Date = new Date(),
): Promise<string> {
  const token = randomToken();
  await db.transaction(async (tx) => {
    const lock = `vrata.email_tokens:${purpose}:${userId}`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
    await tx
      .delete(emailTokens)
      .where(
        and(
          eq(emailTokens.realmId, realmId),
          eq(emailTokens.userId, userId),
          eq(emailTokens.purpose, purpose),
        ),
      );
    await tx.insert(emailTokens).values({
      realmId,
      userId,
      purpose,
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + EMAIL_TOKEN_TTL_MS[purpose]),
    });
  });
  return token;
}

/** Makes every unused token of the user for this purpose worthless, once it has served. */
export async function voidEmailTokens(
  db: Database,
  realmId: string,
  userId: string,
  purpose: EmailTokenPurpose,
  now: Date = new Date(),
): Promise<void> {
  await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(emailTokens.realmId, realmId),
        eq(emailTokens.userId, userId),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
      ),
    );
}

export type RedeemResult = { readonly ok: true; readonly userId: string } | { readonly ok: false };

/**
 * Redeems a token exactly once: one UPDATE marks it used only if it belongs to this realm, has this
 * purpose, is unused and unexpired, so two concurrent redemptions cannot both succeed. Every failure looks
 * the same to the caller (SEC-AUTH-03).
 */
export async function redeemEmailToken(
  db: Database,
  realmId: string,
  token: string,
  purpose: EmailTokenPurpose,
  now: Date = new Date(),
): Promise<RedeemResult> {
  if (!TOKEN_FORMAT.test(token)) return { ok: false };
  const [redeemed] = await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(emailTokens.realmId, realmId),
        eq(emailTokens.tokenHash, sha256(token)),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, now),
      ),
    )
    .returning({ userId: emailTokens.userId });
  return redeemed === undefined ? { ok: false } : { ok: true, userId: redeemed.userId };
}
