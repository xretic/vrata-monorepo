// SPDX-License-Identifier: Apache-2.0
// User management for admin-api (B1.20): search, read, disable/enable, revoke sessions. Every
// write is audited (SEC-DATA-05). Sessions, grants and tokens live in oidc_payloads, which
// vrata_admin cannot touch: revocation goes through vrata.revoke_user_grants (migration 0005).

import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { passwordCredentials, realmInvitations, totpCredentials, users } from '../schema/index.js';
import type { AuditEventInput, Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { withdrawInvitations } from './members.js';
import { withEvents } from './outbox.js';

export interface UserSummary {
	readonly id: string;
	readonly email: string;
	readonly emailVerified: boolean;
	readonly displayName: string | null;
	readonly avatar: string | null;
	readonly status: 'active' | 'disabled';
	readonly createdAt: Date;
	readonly lastLoginAt: Date | null;
}

export interface UserDetails extends UserSummary {
	readonly hasPassword: boolean;
	readonly mfa: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const columns = {
	id: users.id,
	email: users.email,
	emailVerifiedAt: users.emailVerifiedAt,
	displayName: users.displayName,
	avatar: users.avatar,
	status: users.status,
	createdAt: users.createdAt,
	lastLoginAt: users.lastLoginAt,
};

interface Row {
	readonly id: string;
	readonly email: string;
	readonly emailVerifiedAt: Date | null;
	readonly displayName: string | null;
	readonly avatar: string | null;
	readonly status: string;
	readonly createdAt: Date;
	readonly lastLoginAt: Date | null;
}

function summaryOf(row: Row): UserSummary {
	return Object.freeze({
		id: row.id,
		email: row.email,
		emailVerified: row.emailVerifiedAt !== null,
		displayName: row.displayName,
		avatar: row.avatar,
		status: row.status === 'active' ? 'active' : 'disabled',
		createdAt: row.createdAt,
		lastLoginAt: row.lastLoginAt,
	});
}

/** `%`, `_` and `\` in the search text are literal characters, not patterns. */
function likePrefix(text: string): string {
	return `${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/**
 * Users of a realm in id order (UUIDv7: creation order), optionally those whose e-mail starts
 * with `email` (case-insensitive: citext). Keyset pagination with `after`.
 */
export async function searchUsers(
	db: Database,
	realmId: string,
	query: {
		readonly email?: string | undefined;
		readonly limit: number;
		readonly after?: string | undefined;
	},
): Promise<readonly UserSummary[]> {
	if (query.after !== undefined && !UUID.test(query.after)) return [];
	const rows = await db
		.select(columns)
		.from(users)
		.where(
			and(
				eq(users.realmId, realmId),
				query.email === undefined
					? undefined
					: sql`${users.email} like ${likePrefix(query.email)}`,
				query.after === undefined ? undefined : gt(users.id, query.after),
			),
		)
		.orderBy(asc(users.id))
		.limit(query.limit);
	return Object.freeze(rows.map(summaryOf));
}

export async function getUser(
	db: Database,
	realmId: string,
	userId: string,
): Promise<UserDetails | undefined> {
	if (!UUID.test(userId)) return undefined;
	const [row] = await db
		.select({
			...columns,
			hasPassword: sql<boolean>`exists (select 1 from ${passwordCredentials} where ${passwordCredentials.realmId} = ${users.realmId} and ${passwordCredentials.userId} = ${users.id})`,
		})
		.from(users)
		.where(and(eq(users.realmId, realmId), eq(users.id, userId)))
		.limit(1);
	if (row === undefined) return undefined;
	const [factor] = await db
		.select({ id: totpCredentials.id })
		.from(totpCredentials)
		.where(
			and(
				eq(totpCredentials.realmId, realmId),
				eq(totpCredentials.userId, row.id),
				isNotNull(totpCredentials.confirmedAt),
			),
		)
		.limit(1);
	return Object.freeze({
		...summaryOf(row),
		hasPassword: row.hasPassword,
		mfa: factor !== undefined,
	});
}

export type UserCommandResult =
	| { readonly ok: true; readonly revoked: number }
	| { readonly ok: false; readonly reason: 'not_found' };

function audit(
	realmId: string,
	userId: string,
	action: string,
	actor: AdminActor,
	outcome: 'success' | 'failure',
	details: Record<string, unknown>,
): AuditEventInput {
	return {
		realmId,
		actorType: 'admin',
		actorId: actor.adminId,
		action,
		targetType: 'user',
		targetId: userId,
		outcome,
		details,
		...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
	};
}

/** Runs the revocation once, through the user's own row, so it only ever targets a user of this realm. */
async function revoke(tx: Database, realmId: string, userId: string): Promise<number> {
	const [row] = await tx
		.select({
			removed: sql<number>`vrata.revoke_user_grants(${users.realmId}, ${users.id})`.mapWith(
				Number,
			),
		})
		.from(users)
		.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
	return row?.removed ?? 0;
}

/**
 * Disabling also revokes every session, grant and token of the user, so a disabled user is out
 * at once (JWT access tokens for admin-api expire within 5 minutes; admin-api also re-reads the
 * user on every request). Setting the current status again is a no-op that is still audited.
 */
export async function setUserStatus(
	db: Database,
	realmId: string,
	userId: string,
	status: 'active' | 'disabled',
	actor: AdminActor,
): Promise<UserCommandResult> {
	const action = status === 'disabled' ? 'user.disabled' : 'user.enabled';
	if (!UUID.test(userId)) return { ok: false, reason: 'not_found' };
	return withEvents<UserCommandResult>(db, async (tx) => {
		const [row] = await tx
			.update(users)
			.set({ status })
			.where(and(eq(users.realmId, realmId), eq(users.id, userId)))
			.returning({ id: users.id });
		if (row === undefined) {
			return {
				result: { ok: false, reason: 'not_found' },
				audit: audit(realmId, userId, action, actor, 'failure', { reason: 'not_found' }),
				events: [],
			};
		}
		const revoked = status === 'disabled' ? await revoke(tx, realmId, userId) : 0;
		// SEC-ORG-02: whoever took over the account may have invited themselves.
		const closed =
			status === 'disabled'
				? await withdrawInvitations(tx, eq(realmInvitations.invitedBy, userId))
				: {};
		return {
			result: { ok: true, revoked },
			audit: audit(realmId, userId, action, actor, 'success', { revoked, ...closed }),
			events:
				status === 'disabled'
					? [{ type: 'session.revoked', payload: { userId, reason: 'admin' } }]
					: [],
		};
	});
}

/** Signs the user out everywhere: sessions, grants, codes, access and refresh tokens. */
export async function revokeUserSessions(
	db: Database,
	realmId: string,
	userId: string,
	actor: AdminActor,
): Promise<UserCommandResult> {
	const action = 'user.sessions_revoked';
	if (!UUID.test(userId)) return { ok: false, reason: 'not_found' };
	return withEvents<UserCommandResult>(db, async (tx) => {
		const [row] = await tx
			.select({ id: users.id })
			.from(users)
			.where(and(eq(users.realmId, realmId), eq(users.id, userId)))
			.limit(1);
		if (row === undefined) {
			return {
				result: { ok: false, reason: 'not_found' },
				audit: audit(realmId, userId, action, actor, 'failure', { reason: 'not_found' }),
				events: [],
			};
		}
		const revoked = await revoke(tx, realmId, userId);
		return {
			result: { ok: true, revoked },
			audit: audit(realmId, userId, action, actor, 'success', { revoked }),
			events: [{ type: 'session.revoked', payload: { userId, reason: 'admin' } }],
		};
	});
}
