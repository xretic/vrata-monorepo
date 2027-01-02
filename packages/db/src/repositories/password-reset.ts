// SPDX-License-Identifier: Apache-2.0
// Password reset (B1.15, docs/architecture/flows.md §3). The idp records the request; the worker
// mints the 30-minute token and sends it. Completing a reset changes the password and revokes
// every session, grant and token of the user in one transaction (SEC-AUTH-07).

import { and, eq, sql } from 'drizzle-orm';
import {
	mfaFailures,
	oidcPayloads,
	passwordCredentials,
	totpCredentials,
	users,
} from '../schema/index.js';
import { appendAuditEvent, type Database } from './audit.js';
import { redeemEmailToken, voidEmailTokens } from './email-tokens.js';
import { withEvents } from './outbox.js';
import { context, mailFor, viaSite, type RequestContext } from './request-context.js';

/**
 * Records a reset request. For an active user of the realm it emits
 * `user.password_reset_requested`; for an unknown or disabled address it writes only a failure
 * audit event without the typed e-mail. The caller answers the same in every case (SEC-AUTH-03).
 */
export async function requestPasswordReset(
	db: Database,
	realmId: string,
	email: string,
	request: RequestContext = {},
): Promise<void> {
	const [user] = await db
		.select({ id: users.id, status: users.status })
		.from(users)
		.where(and(eq(users.realmId, realmId), eq(users.email, email)))
		.limit(1);
	if (user?.status !== 'active') {
		await appendAuditEvent(db, {
			realmId,
			actorType: 'user',
			action: 'user.password_reset_requested',
			outcome: 'failure',
			...(user === undefined ? {} : { targetType: 'user', targetId: user.id }),
			...context(request),
			details: {
				reason: user === undefined ? 'unknown_account' : 'disabled',
				...viaSite(request),
			},
		});
		return;
	}
	await withEvents(db, () =>
		Promise.resolve({
			result: undefined,
			audit: {
				realmId,
				actorType: 'user' as const,
				action: 'user.password_reset_requested',
				targetType: 'user',
				targetId: user.id,
				outcome: 'success' as const,
				...context(request),
				details: viaSite(request),
			},
			events: [
				{
					type: 'user.password_reset_requested' as const,
					payload: mailFor(user.id, request),
				},
			],
		}),
	);
}

/** What the idp decides once it sees the current hash: a new hash, or why not. */
export type NewPassword =
	| { readonly ok: true; readonly hash: string }
	| { readonly ok: false; readonly reason: 'same_as_previous' };

export type ResetResult =
	| { readonly ok: true; readonly userId: string }
	| { readonly ok: false; readonly reason: 'invalid_token' | 'same_as_previous' };

class Rollback extends Error {
	constructor(readonly reason: 'invalid_token' | 'same_as_previous') {
		super(reason);
	}
}

/**
 * Redeems a reset token of the realm and, if `choose` accepts the new password, stores it,
 * revokes every `oidc-provider` record of the user in the realm (sessions, grants, codes, access
 * and refresh tokens) and every sign-in made so far, voids the user's other reset links, marks the
 * address verified (the token proved the mailbox) and emits `user.password_changed` and
 * `session.revoked`. Any refusal rolls everything back, so the token
 * stays usable for another attempt. The MFA factors of a verified address are not touched (threat
 * A12). Those of an unverified one go: until now anybody could have set them up (SEC-AUTH-12), and
 * they would lock out the owner of the mailbox.
 */
export async function completePasswordReset(
	db: Database,
	realmId: string,
	token: string,
	choose: (currentHash: string | undefined) => Promise<NewPassword>,
	request: RequestContext = {},
	now: Date = new Date(),
): Promise<ResetResult> {
	try {
		const userId = await withEvents(db, async (tx) => {
			const redeemed = await redeemEmailToken(tx, realmId, token, 'reset_password', now);
			if (!redeemed.ok) throw new Rollback('invalid_token');
			const [user] = await tx
				.select({ id: users.id, emailVerifiedAt: users.emailVerifiedAt })
				.from(users)
				.where(
					and(
						eq(users.realmId, realmId),
						eq(users.id, redeemed.userId),
						eq(users.status, 'active'),
					),
				)
				.limit(1);
			if (user === undefined) throw new Rollback('invalid_token');
			const [current] = await tx
				.select({ hash: passwordCredentials.hash })
				.from(passwordCredentials)
				.where(
					and(
						eq(passwordCredentials.realmId, realmId),
						eq(passwordCredentials.userId, user.id),
					),
				)
				.limit(1);
			const chosen = await choose(current?.hash);
			if (!chosen.ok) throw new Rollback(chosen.reason);
			await tx
				.insert(passwordCredentials)
				.values({ realmId, userId: user.id, hash: chosen.hash, updatedAt: now })
				.onConflictDoUpdate({
					target: passwordCredentials.userId,
					set: { hash: chosen.hash, updatedAt: now, mustChange: false },
				});
			// After the hash: a login still checking the old password now waits for this transaction.
			await tx
				.update(users)
				.set({
					sessionsRevokedAt: sql`clock_timestamp()`,
					...(user.emailVerifiedAt === null ? { emailVerifiedAt: now } : {}),
					// The link came by mail, so it is no longer only the word of an administrator.
					emailVouched: false,
				})
				.where(and(eq(users.realmId, realmId), eq(users.id, user.id)));
			if (user.emailVerifiedAt === null) {
				for (const table of [totpCredentials, mfaFailures]) {
					await tx
						.delete(table)
						.where(and(eq(table.realmId, realmId), eq(table.userId, user.id)));
				}
			}
			// Another link that is still out there must not undo the password just chosen.
			await voidEmailTokens(tx, realmId, user.id, 'reset_password', now);
			const revoked = await tx
				.delete(oidcPayloads)
				.where(and(eq(oidcPayloads.realmId, realmId), eq(oidcPayloads.accountId, user.id)))
				.returning({ type: oidcPayloads.type });
			return {
				result: user.id,
				audit: {
					realmId,
					actorType: 'user' as const,
					actorId: user.id,
					action: 'user.password_reset',
					targetType: 'user',
					targetId: user.id,
					outcome: 'success' as const,
					...context(request),
					details: { revoked: revoked.length, ...viaSite(request) },
				},
				events: [
					{ type: 'user.password_changed' as const, payload: { userId: user.id } },
					{
						type: 'session.revoked' as const,
						payload: { userId: user.id, reason: 'password_reset' as const },
					},
				],
			};
		});
		return { ok: true, userId };
	} catch (error) {
		if (error instanceof Rollback) return { ok: false, reason: error.reason };
		throw error;
	}
}
