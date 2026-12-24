// SPDX-License-Identifier: Apache-2.0
// TOTP second factor (B1.16, docs/architecture/mfa.md). Seeds are envelope-encrypted with AAD
// totp_credentials/secret_enc/id. A factor is pending until its first valid code; every attempt
// is limited per user (5 failures / 15 minutes) and a code's step is never accepted twice
// (SEC-AUTH-08). Every attempt writes an audit event in the same transaction as its effect.

import { decrypt, encrypt, verifyTotp, type Keyring } from '@vrata/crypto';
import {
  DEFAULT_MFA_THROTTLE,
  afterMfaFailure,
  mfaAttemptAllowed,
  type MfaFailureState,
  type MfaThrottlePolicy,
} from '@vrata/domain';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { mfaFailures, totpCredentials, users } from '../schema/index.js';
import { signInRevoked } from './accounts.js';
import type { AuditEventInput, Database } from './audit.js';
import { withEvents, type Change } from './outbox.js';
import type { RequestContext } from './password-reset.js';

export const totpSecretAad = (id: string) => ({
  table: 'totp_credentials',
  column: 'secret_enc',
  rowId: id,
});

/**
 * Locks the user's row and says whether their sign-in may still act. A second factor outlives the
 * session, so a sign-in that was revoked must not bind one (SEC-AUTH-07): its session row can come
 * back, and the lock makes a revocation that is just being committed count.
 */
async function lockSignIn(
  tx: Database,
  realmId: string,
  userId: string,
  signedInAt: number,
): Promise<'ok' | 'unknown_user' | 'revoked'> {
  const [user] = await tx
    .select({ revokedAt: users.sessionsRevokedAt })
    .from(users)
    .where(and(eq(users.realmId, realmId), eq(users.id, userId), eq(users.status, 'active')))
    .for('update');
  if (user === undefined) return 'unknown_user';
  return signInRevoked(user.revokedAt, signedInAt) ? 'revoked' : 'ok';
}

const ownTotp = (realmId: string, userId: string) =>
  and(eq(totpCredentials.realmId, realmId), eq(totpCredentials.userId, userId));
const ownFailures = (realmId: string, userId: string) =>
  and(eq(mfaFailures.realmId, realmId), eq(mfaFailures.userId, userId));

/** Whether the user of the realm has a confirmed TOTP factor. */
export async function hasConfirmedTotp(
  db: Database,
  realmId: string,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: totpCredentials.id })
    .from(totpCredentials)
    .where(and(ownTotp(realmId, userId), isNotNull(totpCredentials.confirmedAt)))
    .limit(1);
  return row !== undefined;
}

export type EnrollmentStart =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'already_enrolled' | 'unknown_user' | 'revoked' };

/**
 * Stores `secret` as the user's pending factor, replacing an older pending one. Phase 1 allows
 * one confirmed TOTP factor per user, so a user who has one cannot start another here.
 */
export function startTotpEnrollment(
  db: Database,
  keyring: Keyring,
  realmId: string,
  userId: string,
  secret: Uint8Array,
  signedInAt: number,
): Promise<EnrollmentStart> {
  return db.transaction(async (tx) => {
    // The user row is also the lock between two parallel enrolments: they must not both insert a
    // pending factor (the user would scan one secret while the other is the one checked).
    const signIn = await lockSignIn(tx, realmId, userId, signedInAt);
    if (signIn !== 'ok') return { ok: false, reason: signIn };
    if (await hasConfirmedTotp(tx, realmId, userId)) {
      return { ok: false, reason: 'already_enrolled' };
    }
    await tx
      .delete(totpCredentials)
      .where(and(ownTotp(realmId, userId), isNull(totpCredentials.confirmedAt)));
    // The AAD binds the ciphertext to the row ID, which the database assigns: insert, then fill
    // in the seed. Both happen in this transaction, so the empty value is never visible.
    const [row] = await tx
      .insert(totpCredentials)
      .values({ realmId, userId, secretEnc: new Uint8Array(0) })
      .returning({ id: totpCredentials.id });
    if (row === undefined) throw new Error('totp: insert returned no row');
    await tx
      .update(totpCredentials)
      .set({ secretEnc: encrypt(keyring, secret, totpSecretAad(row.id)) })
      .where(eq(totpCredentials.id, row.id));
    return { ok: true };
  });
}

export type TotpAttempt =
  | { readonly ok: true; readonly enrolled: boolean }
  | {
      readonly ok: false;
      readonly reason: 'invalid_code' | 'rate_limited' | 'not_enrolled' | 'revoked';
    };

export interface TotpAttemptOptions {
  readonly now?: Date;
  readonly policy?: MfaThrottlePolicy;
  readonly request?: RequestContext;
}

/**
 * Checks a code against the user's confirmed factor or, if there is none, the pending one (which
 * the first valid code confirms). Locks the user's failure row and factor for the duration, so
 * two concurrent attempts cannot both use one step or both escape the limit.
 */
export function attemptTotp(
  db: Database,
  keyring: Keyring,
  realmId: string,
  userId: string,
  code: string,
  /** The first step's `loginTs`, in seconds. */
  signedInAt: number,
  options: TotpAttemptOptions = {},
): Promise<TotpAttempt> {
  const now = options.now ?? new Date();
  const policy = options.policy ?? DEFAULT_MFA_THROTTLE;
  const audit = (
    outcome: 'success' | 'failure',
    action: string,
    details: Record<string, unknown>,
  ): AuditEventInput => ({
    realmId,
    actorType: 'user',
    actorId: userId,
    action,
    targetType: 'user',
    targetId: userId,
    outcome,
    ...(options.request?.ip === undefined ? {} : { ip: options.request.ip }),
    ...(options.request?.userAgent === undefined
      ? {}
      : { userAgent: options.request.userAgent.slice(0, 512) }),
    details: { method: 'totp', ...details },
  });
  const refuse = (
    reason: 'invalid_code' | 'rate_limited' | 'not_enrolled' | 'revoked',
  ): Change<TotpAttempt> => ({
    result: { ok: false, reason },
    audit: audit('failure', 'user.mfa_verified', { reason }),
    events: [],
  });

  return withEvents(db, async (tx): Promise<Change<TotpAttempt>> => {
    const signIn = await lockSignIn(tx, realmId, userId, signedInAt);
    if (signIn !== 'ok') return refuse(signIn === 'revoked' ? 'revoked' : 'not_enrolled');
    // The row must exist before it is locked: `FOR UPDATE` on a missing row locks nothing, and
    // parallel attempts would all read "no failures" and escape the limit together. A row with
    // zero failures means no live window.
    // A concurrent success may delete the row while this one waits for it: insert it again.
    let locked: MfaFailureState | undefined;
    for (let tries = 0; locked === undefined && tries < 3; tries += 1) {
      await tx
        .insert(mfaFailures)
        .values({ realmId, userId, windowStartedAt: now, failures: 0 })
        .onConflictDoNothing({ target: mfaFailures.userId });
      [locked] = await tx
        .select({ windowStartedAt: mfaFailures.windowStartedAt, failures: mfaFailures.failures })
        .from(mfaFailures)
        .where(ownFailures(realmId, userId))
        .for('update');
    }
    if (locked === undefined) throw new Error('mfa_failures: could not lock the failure row');
    const failures = locked.failures === 0 ? undefined : locked;
    if (!mfaAttemptAllowed(failures, now, policy).allowed) return refuse('rate_limited');

    // Confirmed first, then the newest pending one.
    const [factor] = await tx
      .select({
        id: totpCredentials.id,
        secretEnc: totpCredentials.secretEnc,
        lastUsedStep: totpCredentials.lastUsedStep,
        confirmedAt: totpCredentials.confirmedAt,
      })
      .from(totpCredentials)
      .where(ownTotp(realmId, userId))
      .orderBy(sql`${totpCredentials.confirmedAt} is null`, desc(totpCredentials.createdAt))
      .limit(1)
      .for('update');
    if (factor === undefined) return refuse('not_enrolled');

    const step = verifyTotp(decrypt(keyring, factor.secretEnc, totpSecretAad(factor.id)), code, {
      now,
      lastUsedStep: factor.lastUsedStep === null ? undefined : Number(factor.lastUsedStep),
    });
    if (step === undefined) {
      const next = afterMfaFailure(failures, now, policy);
      await tx
        .insert(mfaFailures)
        .values({ realmId, userId, ...next })
        .onConflictDoUpdate({ target: mfaFailures.userId, set: next });
      return refuse('invalid_code');
    }

    const enrolled = factor.confirmedAt === null;
    await tx
      .update(totpCredentials)
      .set({
        lastUsedStep: BigInt(step),
        lastUsedAt: now,
        ...(enrolled ? { confirmedAt: now } : {}),
      })
      .where(eq(totpCredentials.id, factor.id));
    await tx.delete(mfaFailures).where(ownFailures(realmId, userId));
    return {
      result: { ok: true, enrolled },
      audit: audit('success', enrolled ? 'user.mfa_enrolled' : 'user.mfa_verified', {}),
      events: enrolled ? [{ type: 'user.mfa_enrolled', payload: { userId } }] : [],
    };
  });
}
