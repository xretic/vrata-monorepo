// SPDX-License-Identifier: Apache-2.0
// Gives an administrator, or somebody who works in an organization (ADR-0024), who lost the authenticator app or the password a new start
// (docs/architecture/deployment.md#locked-out-administrator). Everything goes at once: password,
// factors, sessions and older links. Removing only the factor would let whoever knows the password
// enrol a phone of their own before the owner does.
//
// Runs as vrata_owner, in a one-off job: no service role may take over an existing administrator.

import { randomToken, sha256 } from '@vrata/crypto';
import { and, eq, exists, inArray, or, sql } from 'drizzle-orm';
import {
	emailTokens,
	mfaFailures,
	oidcPayloads,
	passwordCredentials,
	realmInvitations,
	realmMembers,
	roles,
	totpCredentials,
	userRoles,
	users,
} from '../schema/index.js';
import { ADMIN_ROLES } from './admins.js';
import type { AuditEventInput, Database } from './audit.js';
import { SYSTEM_REALM } from './bootstrap.js';
import { withdrawInvitations } from './members.js';
import { withEvents } from './outbox.js';
import { findRealmBySlug } from './realms.js';

export type AdminRecovery =
	| {
			readonly ok: true;
			/** Raw token for the link; only its hash is stored. Print it, never log it. */
			readonly token: string;
	  }
	/** No active user of the `system` realm with this address is an operator or a member of an organization. */
	| { readonly ok: false };

/** Like the first owner's link (SEC-AUTH-11). */
const LINK_TTL = sql`now() + interval '24 hours'`;

export async function recoverAdmin(db: Database, email: string): Promise<AdminRecovery> {
	const realm = await findRealmBySlug(db, SYSTEM_REALM.slug);
	if (realm === undefined) return { ok: false };
	const realmId = realm.id;
	const audit = (
		outcome: 'success' | 'failure',
		details: Record<string, unknown>,
		userId?: string,
	): AuditEventInput => ({
		realmId,
		actorType: 'system',
		actorId: 'cli',
		action: 'admin.recovered',
		...(userId === undefined ? {} : { targetType: 'user', targetId: userId }),
		outcome,
		details,
	});
	return withEvents<AdminRecovery>(db, async (tx) => {
		const assigned = tx
			.select({ id: roles.id })
			.from(userRoles)
			.innerJoin(
				roles,
				and(eq(roles.realmId, userRoles.realmId), eq(roles.id, userRoles.roleId)),
			)
			.where(
				and(
					eq(userRoles.realmId, users.realmId),
					eq(userRoles.userId, users.id),
					inArray(roles.name, [...ADMIN_ROLES]),
				),
			);
		const works = tx
			.select({ id: realmMembers.realmId })
			.from(realmMembers)
			.where(eq(realmMembers.userId, users.id));
		// The lock makes a second factor that is being confirmed right now wait, and then fail.
		const [user] = await tx
			.select({ id: users.id })
			.from(users)
			.where(
				and(
					eq(users.realmId, realmId),
					eq(users.email, email),
					eq(users.status, 'active'),
					or(exists(assigned), exists(works)),
				),
			)
			.for('update');
		if (user === undefined) {
			// The address typed is not recorded: it may belong to somebody else.
			return {
				result: { ok: false },
				audit: audit('failure', { reason: 'unknown_admin' }),
				events: [],
			};
		}
		const userId = user.id;
		const passwords = await tx
			.delete(passwordCredentials)
			.where(
				and(
					eq(passwordCredentials.realmId, realmId),
					eq(passwordCredentials.userId, userId),
				),
			)
			.returning({ id: passwordCredentials.userId });
		const factors = await tx
			.delete(totpCredentials)
			.where(and(eq(totpCredentials.realmId, realmId), eq(totpCredentials.userId, userId)))
			.returning({ id: totpCredentials.id });
		await tx
			.delete(mfaFailures)
			.where(and(eq(mfaFailures.realmId, realmId), eq(mfaFailures.userId, userId)));
		await tx
			.delete(emailTokens)
			.where(and(eq(emailTokens.realmId, realmId), eq(emailTokens.userId, userId)));
		await tx
			.update(users)
			.set({ sessionsRevokedAt: sql`clock_timestamp()` })
			.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
		const sessions = await tx
			.delete(oidcPayloads)
			.where(and(eq(oidcPayloads.realmId, realmId), eq(oidcPayloads.accountId, userId)))
			.returning({ type: oidcPayloads.type });
		// SEC-ORG-02: whoever knew the password may have invited themselves.
		const closed = await withdrawInvitations(tx, eq(realmInvitations.invitedBy, userId));
		const token = randomToken();
		await tx.insert(emailTokens).values({
			realmId,
			userId,
			purpose: 'reset_password',
			tokenHash: sha256(token),
			expiresAt: LINK_TTL,
		});
		return {
			result: { ok: true, token },
			audit: audit(
				'success',
				{
					password_removed: passwords.length > 0,
					factors_removed: factors.length,
					revoked: sessions.length,
					...closed,
				},
				userId,
			),
			events: [{ type: 'session.revoked', payload: { userId, reason: 'admin' } }],
		};
	});
}
