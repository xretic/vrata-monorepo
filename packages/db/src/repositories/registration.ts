// SPDX-License-Identifier: Apache-2.0
// Self-registration and e-mail verification (B1.14, docs/architecture/flows.md §2). Both
// branches of a registration (new e-mail, taken e-mail) commit an audit event and a domain event;
// the worker turns them into mails, so the caller can answer identically (SEC-AUTH-03).

import { and, eq } from 'drizzle-orm';
import { passwordCredentials, users } from '../schema/index.js';
import type { Database } from './audit.js';
import { redeemEmailToken } from './email-tokens.js';
import { withEvents, type Change } from './outbox.js';

export interface RegistrationInput {
  readonly realmId: string;
  readonly email: string;
  /** argon2id PHC string of the normalised password (hashed in both branches by the caller). */
  readonly passwordHash: string;
  readonly ip?: string;
  readonly userAgent?: string;
}

export interface RegistrationResult {
  readonly created: boolean;
  readonly userId: string;
}

function requestContext(input: RegistrationInput) {
  return {
    ...(input.ip === undefined ? {} : { ip: input.ip }),
    ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent.slice(0, 512) }),
  };
}

/**
 * Creates an unverified user with a password and asks the worker for a verification mail; if
 * the e-mail is taken, asks the worker to tell its owner instead. Concurrent registrations of
 * one e-mail are settled by the unique index (ON CONFLICT DO NOTHING).
 */
export function registerUser(db: Database, input: RegistrationInput): Promise<RegistrationResult> {
  return withEvents(db, async (tx): Promise<Change<RegistrationResult>> => {
    const [inserted] = await tx
      .insert(users)
      .values({ realmId: input.realmId, email: input.email })
      .onConflictDoNothing()
      .returning({ id: users.id });
    if (inserted !== undefined) {
      await tx
        .insert(passwordCredentials)
        .values({ realmId: input.realmId, userId: inserted.id, hash: input.passwordHash });
      return {
        result: { created: true, userId: inserted.id },
        audit: {
          realmId: input.realmId,
          actorType: 'user',
          actorId: inserted.id,
          action: 'user.registered',
          targetType: 'user',
          targetId: inserted.id,
          outcome: 'success',
          ...requestContext(input),
          details: { method: 'password' },
        },
        events: [
          { type: 'user.created', payload: { userId: inserted.id } },
          { type: 'user.verification_requested', payload: { userId: inserted.id } },
        ],
      };
    }
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.realmId, input.realmId), eq(users.email, input.email)))
      .limit(1);
    if (existing === undefined) throw new Error('registration: conflict without an existing user');
    return {
      result: { created: false, userId: existing.id },
      audit: {
        realmId: input.realmId,
        actorType: 'user',
        action: 'user.registration_attempted',
        targetType: 'user',
        targetId: existing.id,
        outcome: 'failure',
        ...requestContext(input),
        details: { reason: 'email_taken' },
      },
      events: [{ type: 'user.registration_attempted', payload: { userId: existing.id } }],
    };
  });
}

class NotVerified extends Error {}

/**
 * Redeems a verification token and marks the address verified, with audit and domain event, in
 * one transaction. A token of another realm is not found here. The token of a disabled user rolls
 * back and stays usable, until the account is enabled again.
 */
export async function verifyEmail(
  db: Database,
  realmId: string,
  token: string,
  now: Date = new Date(),
): Promise<{ readonly ok: true; readonly userId: string } | { readonly ok: false }> {
  try {
    const userId = await withEvents(db, async (tx) => {
      const redeemed = await redeemEmailToken(tx, realmId, token, 'verify_email', now);
      if (!redeemed.ok) throw new NotVerified();
      const [user] = await tx
        .update(users)
        .set({ emailVerifiedAt: now })
        .where(
          and(
            eq(users.realmId, realmId),
            eq(users.id, redeemed.userId),
            eq(users.status, 'active'),
          ),
        )
        .returning({ id: users.id });
      if (user === undefined) throw new NotVerified();
      return {
        result: user.id,
        audit: {
          realmId,
          actorType: 'user',
          actorId: user.id,
          action: 'user.email_verified',
          targetType: 'user',
          targetId: user.id,
          outcome: 'success',
        },
        events: [{ type: 'user.email_verified', payload: { userId: user.id } }],
      };
    });
    return { ok: true, userId };
  } catch (error) {
    if (error instanceof NotVerified) return { ok: false };
    throw error;
  }
}
