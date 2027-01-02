// SPDX-License-Identifier: Apache-2.0
// Self-registration and e-mail verification (B1.14, docs/architecture/flows.md §2). Both
// branches of a registration (new e-mail, taken e-mail) commit an audit event and a domain event;
// the worker turns them into mails, so the caller can answer identically (SEC-AUTH-03).

import { and, eq } from 'drizzle-orm';
import { passwordCredentials, users } from '../schema/index.js';
import { appendAuditEvent, type Database } from './audit.js';
import { redeemEmailToken } from './email-tokens.js';
import { withEvents, type Change } from './outbox.js';
import { context, mailFor, viaSite, type RequestContext } from './request-context.js';

export interface RegistrationInput extends RequestContext {
	readonly realmId: string;
	readonly email: string;
	/** argon2id PHC string of the normalised password (hashed in both branches by the caller). */
	readonly passwordHash: string;
}

export interface RegistrationResult {
	readonly created: boolean;
	readonly userId: string;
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
					...context(input),
					details: { method: 'password', ...viaSite(input) },
				},
				events: [
					{ type: 'user.created', payload: { userId: inserted.id } },
					{ type: 'user.verification_requested', payload: mailFor(inserted.id, input) },
				],
			};
		}
		const [existing] = await tx
			.select({ id: users.id })
			.from(users)
			.where(and(eq(users.realmId, input.realmId), eq(users.email, input.email)))
			.limit(1);
		if (existing === undefined)
			throw new Error('registration: conflict without an existing user');
		return {
			result: { created: false, userId: existing.id },
			audit: {
				realmId: input.realmId,
				actorType: 'user',
				action: 'user.registration_attempted',
				targetType: 'user',
				targetId: existing.id,
				outcome: 'failure',
				...context(input),
				details: { reason: 'email_taken', ...viaSite(input) },
			},
			events: [{ type: 'user.registration_attempted', payload: { userId: existing.id } }],
		};
	});
}

export type VerifyEmailResult =
	| { readonly ok: true; readonly userId: string }
	| { readonly ok: false; readonly reason: 'invalid_token' | 'wrong_password' };

class NotVerified extends Error {}
class WrongPassword extends Error {
	constructor(readonly userId: string) {
		super('wrong_password');
	}
}

/**
 * Redeems a verification token and marks the address verified, with audit and domain event, in
 * one transaction. A token of another realm is not found here. The token of a disabled user rolls
 * back and stays usable, until the account is enabled again.
 *
 * The token proves the mailbox, and `checkPassword` that whoever opened the link also chose the
 * password (SEC-AUTH-12): anybody can register somebody else's address, and its owner must not
 * confirm a stranger's password. A wrong one rolls back too; the way out is a password reset.
 */
export async function verifyEmail(
	db: Database,
	realmId: string,
	token: string,
	checkPassword: (currentHash: string | undefined) => Promise<boolean>,
	request: RequestContext = {},
	now: Date = new Date(),
): Promise<VerifyEmailResult> {
	try {
		const userId = await withEvents(db, async (tx) => {
			const redeemed = await redeemEmailToken(tx, realmId, token, 'verify_email', now);
			if (!redeemed.ok) throw new NotVerified();
			const [current] = await tx
				.select({ hash: passwordCredentials.hash })
				.from(passwordCredentials)
				.where(
					and(
						eq(passwordCredentials.realmId, realmId),
						eq(passwordCredentials.userId, redeemed.userId),
					),
				)
				.limit(1);
			if (!(await checkPassword(current?.hash))) throw new WrongPassword(redeemed.userId);
			const [user] = await tx
				.update(users)
				.set({ emailVerifiedAt: now, emailVouched: false })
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
					...context(request),
					details: viaSite(request),
				},
				events: [{ type: 'user.email_verified', payload: { userId: user.id } }],
			};
		});
		return { ok: true, userId };
	} catch (error) {
		if (error instanceof NotVerified) return { ok: false, reason: 'invalid_token' };
		if (!(error instanceof WrongPassword)) throw error;
		await appendAuditEvent(db, {
			realmId,
			actorType: 'user',
			action: 'user.email_verified',
			targetType: 'user',
			targetId: error.userId,
			outcome: 'failure',
			...context(request),
			details: { reason: 'wrong_password', ...viaSite(request) },
		});
		return { ok: false, reason: 'wrong_password' };
	}
}
