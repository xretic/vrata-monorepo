// SPDX-License-Identifier: Apache-2.0
// User management for admin-api (B1.20): search, read, disable/enable, revoke sessions. Every
// write is audited (SEC-DATA-05). Sessions, grants and tokens live in oidc_payloads, which
// vrata_admin cannot touch: revocation goes through vrata.revoke_user_grants (migration 0005).

import type { DomainEventInput } from '@vrata/contracts/events';
import type { RolePermission } from '@vrata/domain';
import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import {
	passwordCredentials,
	realmInvitations,
	realms,
	totpCredentials,
	userRoles,
	users,
} from '../schema/index.js';
import type { AuditEventInput, Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { withdrawInvitations } from './members.js';
import { withEvents, type Change } from './outbox.js';
import {
	labelsOf,
	loadRoleTree,
	lockUsers,
	mayChange,
	rolesOfPerson,
	type RoleLabel,
} from './role-tree.js';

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
	/** Of the organization, from the strongest; the site reads them from the claim `roles`. */
	readonly roles: readonly RoleLabel[];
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
					: // As the index users_email_prefix_idx has it: citext itself has no index for a prefix.
						sql`lower(${users.email}::text) like lower(${likePrefix(query.email)})`,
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
	const roleIds = await rolesOfPerson(db, userRoles, realmId, row.id);
	return Object.freeze({
		...summaryOf(row),
		hasPassword: row.hasPassword,
		mfa: factor !== undefined,
		roles: roleIds.length === 0 ? [] : await rolesIn(db, realmId, roleIds),
	});
}

/** The roles of operators in `system` are no tree and are shown by `/v1/me`. */
async function rolesIn(db: Database, realmId: string, roleIds: readonly string[]) {
	const [realm] = await db
		.select({ slug: realms.slug })
		.from(realms)
		.where(eq(realms.id, realmId));
	return realm?.slug === 'system' ? [] : labelsOf(await loadRoleTree(db, realmId), roleIds);
}

export interface UserRefusal {
	readonly ok: false;
	/** `forbidden`: the user has a role at the height of the administrator's own, or above (SEC-ORG-04). */
	readonly reason: 'not_found' | 'forbidden';
}
export type UserCommandResult = { readonly ok: true; readonly revoked: number } | UserRefusal;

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

const signedOut = (userId: string): DomainEventInput => ({
	type: 'session.revoked',
	payload: { userId, reason: 'admin' },
});

type RefusalOf<Result> = Extract<Result, { readonly reason: string }> | UserRefusal;

/** What every change of a user has in common: it exists, the administrator stands above it, the log says so. */
function changeUser<Result extends { readonly ok: boolean } = UserCommandResult>(
	db: Database,
	realmId: string,
	userId: string,
	action: string,
	/** `own`: their own account, which takes no right. */
	need: RolePermission | 'own',
	actor: AdminActor,
	work: (
		tx: Database,
		done: (
			result: Result,
			details: Record<string, unknown>,
			events: readonly DomainEventInput[],
		) => Change<Result>,
		refuse: (result: RefusalOf<Result>) => Change<Result | UserRefusal>,
	) => Promise<Change<Result | UserRefusal>>,
): Promise<Result | UserRefusal> {
	if (!UUID.test(userId)) return Promise.resolve({ ok: false, reason: 'not_found' });
	return withEvents<Result | UserRefusal>(db, async (tx) => {
		const refuse = <R extends { readonly reason: string }>(result: R) => ({
			result,
			audit: audit(realmId, userId, action, actor, 'failure', { reason: result.reason }),
			events: [],
		});
		const locked = await lockUsers(tx, actor.adminId, userId);
		if (!locked.some((row) => row.id === userId.toLowerCase() && row.realmId === realmId))
			return refuse({ ok: false, reason: 'not_found' } as const);
		const allowed =
			need === 'own'
				? actor.adminId === userId
				: await mayChange(tx, realmId, actor.adminId, need, userId);
		if (!allowed) return refuse({ ok: false, reason: 'forbidden' } as const);
		return work(
			tx,
			(result, details, events) => ({
				result,
				audit: audit(realmId, userId, action, actor, 'success', details),
				events,
			}),
			refuse,
		);
	});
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
	return changeUser(db, realmId, userId, action, 'manage_users', actor, async (tx, done) => {
		await tx
			.update(users)
			.set({ status })
			.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
		const revoked = status === 'disabled' ? await revoke(tx, realmId, userId) : 0;
		// SEC-ORG-02: whoever took over the account may have invited themselves.
		const closed =
			status === 'disabled'
				? await withdrawInvitations(tx, eq(realmInvitations.invitedBy, userId))
				: {};
		return done(
			{ ok: true, revoked },
			{ revoked, ...closed },
			status === 'disabled' ? [signedOut(userId)] : [],
		);
	});
}

/** Signs the user out everywhere: sessions, grants, codes, access and refresh tokens. */
export async function revokeUserSessions(
	db: Database,
	realmId: string,
	userId: string,
	actor: AdminActor,
): Promise<UserCommandResult> {
	return changeUser(
		db,
		realmId,
		userId,
		'user.sessions_revoked',
		'manage_users',
		actor,
		async (tx, done) => {
			const revoked = await revoke(tx, realmId, userId);
			return done({ ok: true, revoked }, { revoked }, [signedOut(userId)]);
		},
	);
}

/** What somebody can sign in with. */
async function credentialsOf(
	tx: Database,
	realmId: string,
	userId: string,
): Promise<readonly ('password' | 'totp')[]> {
	const has = (table: typeof passwordCredentials | typeof totpCredentials) =>
		tx.$count(table, and(eq(table.realmId, realmId), eq(table.userId, userId)));
	return [
		...((await has(passwordCredentials)) > 0 ? (['password'] as const) : []),
		...((await has(totpCredentials)) > 0 ? (['totp'] as const) : []),
	];
}

export type UpdateUserResult =
	{ readonly ok: true } | UserRefusal | { readonly ok: false; readonly reason: 'email_taken' };

/**
 * Changes what a user is called and how to reach them. A new address signs them out: whoever had the old one must
 * not stay in the account. In `system` only the name changes here: another address would be another person's way in.
 */
export async function updateUser(
	db: Database,
	realmId: string,
	userId: string,
	input: {
		readonly displayName: string | null;
		/** Left out with `emailVerified`: both stay as they are now, whatever the caller saw before. */
		readonly email?: string | undefined;
		/** The administrator vouches for the address; otherwise the user has to confirm it. */
		readonly emailVerified?: boolean | undefined;
	},
	actor: AdminActor,
): Promise<UpdateUserResult> {
	return changeUser<UpdateUserResult>(
		db,
		realmId,
		userId,
		'user.updated',
		'manage_users',
		actor,
		async (tx, done, refuse) => {
			const [before] = await tx
				.select(columns)
				.from(users)
				.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
			if (before === undefined) return refuse({ ok: false, reason: 'not_found' });
			const wasVerified = before.emailVerifiedAt !== null;
			const { email = before.email, emailVerified = wasVerified } = input;
			const newAddress = before.email.toLowerCase() !== email.toLowerCase();
			const changesEmail = before.email !== email || wasVerified !== emailVerified;
			// Whoever changes the address can have the password reset.
			if (
				changesEmail &&
				!(await mayChange(tx, realmId, actor.adminId, 'manage_credentials', userId))
			)
				return refuse({ ok: false, reason: 'forbidden' });
			const held = wasVerified ? [] : await credentialsOf(tx, realmId, userId);
			if (changesEmail) {
				const [row] = await tx
					.select({
						result: sql<string>`vrata.set_user_email(${users.realmId}, ${users.id}, ${email}, ${emailVerified})`,
					})
					.from(users)
					.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
				if (row?.result === 'taken') return refuse({ ok: false, reason: 'email_taken' });
				if (row?.result !== 'changed') return refuse({ ok: false, reason: 'forbidden' });
			}
			await tx
				.update(users)
				.set({ displayName: input.displayName })
				.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
			// SEC-AUTH-12: until now somebody else may have been in this account (vrata.set_user_email).
			const nowConfirmed = !wasVerified && emailVerified;
			const ends = newAddress || nowConfirmed;
			// The function removes these with the confirmation; the log has to say so (SEC-DATA-05).
			const lost = nowConfirmed ? held : [];
			if (ends) await revoke(tx, realmId, userId);
			return done(
				{ ok: true },
				// Which fields, never what they say (SEC-DATA-03).
				{
					changed: [
						...(before.displayName === input.displayName ? [] : ['displayName']),
						...(newAddress ? ['email'] : []),
						...(wasVerified === emailVerified ? [] : ['emailVerified']),
					],
					...(lost.length === 0 ? {} : { removed: lost }),
				},
				ends ? [signedOut(userId)] : [],
			);
		},
	);
}

/** The name of somebody's own account. */
export const renameSelf = (
	db: Database,
	realmId: string,
	userId: string,
	displayName: string | null,
	actor: AdminActor,
): Promise<{ readonly ok: true } | UserRefusal> =>
	changeUser<{ readonly ok: true } | UserRefusal>(
		db,
		realmId,
		userId,
		'user.updated',
		'own',
		actor,
		async (tx, done) => {
			await tx
				.update(users)
				.set({ displayName })
				.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
			return done({ ok: true }, { changed: ['displayName'] }, []);
		},
	);

/** Sets a password that an administrator chose and signs the user out. Not for the people of the console. */
export async function setUserPassword(
	db: Database,
	realmId: string,
	userId: string,
	/** Null when the caller was refused before the work of hashing one: then this only writes that down. */
	passwordHash: string | null,
	actor: AdminActor,
): Promise<UserCommandResult> {
	return changeUser(
		db,
		realmId,
		userId,
		'user.password_set',
		'manage_credentials',
		actor,
		async (tx, done, refuse) => {
			if (passwordHash === null) return refuse({ ok: false, reason: 'forbidden' });
			const [row] = await tx
				.select({
					done: sql<boolean>`vrata.set_user_password(${users.realmId}, ${users.id}, ${passwordHash})`,
				})
				.from(users)
				.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
			if (row?.done !== true) return refuse({ ok: false, reason: 'forbidden' });
			const revoked = await revoke(tx, realmId, userId);
			// The worker tells the user: they should know that it was not them.
			return done({ ok: true, revoked }, { revoked }, [
				{ type: 'user.password_assigned', payload: { userId } },
				signedOut(userId),
			]);
		},
	);
}

/** For somebody who lost their authenticator app. Not for the people of the console. */
export async function removeUserFactors(
	db: Database,
	realmId: string,
	userId: string,
	actor: AdminActor,
): Promise<UserCommandResult> {
	return changeUser(
		db,
		realmId,
		userId,
		'user.mfa_removed',
		'manage_credentials',
		actor,
		async (tx, done, refuse) => {
			const [row] = await tx
				.select({
					removed: sql<
						number | null
					>`vrata.remove_user_factors(${users.realmId}, ${users.id})`,
				})
				.from(users)
				.where(and(eq(users.realmId, realmId), eq(users.id, userId)));
			if (typeof row?.removed !== 'number') return refuse({ ok: false, reason: 'forbidden' });
			const revoked = await revoke(tx, realmId, userId);
			return done({ ok: true, revoked }, { removed: row.removed, revoked }, [
				signedOut(userId),
			]);
		},
	);
}
