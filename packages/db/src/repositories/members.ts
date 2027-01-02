// SPDX-License-Identifier: Apache-2.0
// The people who work in an organization (ADR-0024). Every change is audited in it, and one active owner always
// stays: without one nobody could invite anybody, and only an operator could help.

import { and, asc, eq, gt, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { realmInvitations, realmMembers, realms, users } from '../schema/index.js';
import { findAdminRoles, isAdminRole, type AdminRole } from './admins.js';
import type { AuditEventInput, Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { withEvents } from './outbox.js';

export interface RealmMember {
	readonly userId: string;
	readonly email: string;
	readonly displayName: string | null;
	readonly avatar: string | null;
	readonly role: AdminRole;
	readonly joinedAt: Date;
}

export type MemberResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: 'forbidden' | 'not_found' | 'last_owner' };

export async function listMembers(
	db: Database,
	realmId: string,
	page: { readonly limit: number; readonly after?: string | undefined },
): Promise<readonly RealmMember[]> {
	const rows = await db
		.select({
			userId: realmMembers.userId,
			email: users.email,
			displayName: users.displayName,
			avatar: users.avatar,
			role: realmMembers.role,
			joinedAt: realmMembers.createdAt,
		})
		.from(realmMembers)
		.innerJoin(users, eq(users.id, realmMembers.userId))
		.where(
			and(
				eq(realmMembers.realmId, realmId),
				page.after === undefined ? undefined : gt(realmMembers.userId, page.after),
			),
		)
		.orderBy(asc(realmMembers.userId))
		.limit(page.limit);
	return rows.flatMap(({ role, ...member }) => (isAdminRole(role) ? [{ ...member, role }] : []));
}

export function memberAudit(
	realmId: string,
	actor: AdminActor,
	action: string,
	target: { readonly type: 'member' | 'invitation'; readonly id: string } | undefined,
	details: Record<string, unknown>,
	outcome: 'success' | 'failure' = 'success',
): AuditEventInput {
	return {
		realmId,
		actorType: 'admin',
		actorId: actor.adminId,
		action,
		...(target === undefined ? {} : { targetType: target.type, targetId: target.id }),
		outcome,
		details,
		...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
	};
}

/** Two owners who remove each other at once must not both succeed. */
export async function lockMembers(tx: Database, realmId: string): Promise<void> {
	const lock = `vrata.realm_members:${realmId}`;
	await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
}

/**
 * Whether this person may manage the members now: an active owner of the organization, or among the operators.
 * The guard of admin-api has asked before, but a request can wait for `lockMembers` while they are removed. The
 * lock on their account makes disabling it wait too, and then withdraw what they did here.
 */
export async function mayManageMembers(
	tx: Database,
	realmId: string,
	userId: string,
): Promise<boolean> {
	const system = tx.select({ id: realms.id }).from(realms).where(eq(realms.slug, 'system'));
	const [person] = await tx
		.select({ id: users.id })
		.from(users)
		.where(
			and(inArray(users.realmId, system), eq(users.id, userId), eq(users.status, 'active')),
		)
		.for('share');
	if (person === undefined) return false;
	const [membership] = await tx
		.select({ role: realmMembers.role })
		.from(realmMembers)
		.where(and(eq(realmMembers.realmId, realmId), eq(realmMembers.userId, userId)));
	return membership?.role === 'owner' || (await findAdminRoles(tx, userId)).includes('owner');
}

/** Closes the open invitations that match, and says which, for the audit log. */
export async function withdrawInvitations(
	tx: Database,
	which: SQL | undefined,
): Promise<{ readonly withdrawn?: readonly string[] }> {
	// Always in the same order: disabling somebody and removing them can meet at the same rows.
	const open = await tx
		.select({ id: realmInvitations.id })
		.from(realmInvitations)
		.where(and(eq(realmInvitations.status, 'open'), which))
		.orderBy(asc(realmInvitations.id))
		.for('update');
	if (open.length === 0) return {};
	const ids = open.map(({ id }) => id);
	await tx
		.update(realmInvitations)
		.set({ status: 'withdrawn' })
		.where(inArray(realmInvitations.id, ids));
	return { withdrawn: ids };
}

function changeMember(
	db: Database,
	realmId: string,
	userId: string,
	actor: AdminActor,
	action: string,
	/** What becomes of them; null takes them out. */
	role: AdminRole | null,
): Promise<MemberResult> {
	const target = { type: 'member', id: userId } as const;
	return withEvents<MemberResult>(db, async (tx) => {
		await lockMembers(tx, realmId);
		const them = and(eq(realmMembers.realmId, realmId), eq(realmMembers.userId, userId));
		const [current] = await tx
			.select({ role: realmMembers.role })
			.from(realmMembers)
			.where(them);
		const refuse = (reason: 'forbidden' | 'not_found' | 'last_owner') => ({
			result: { ok: false as const, reason },
			audit: memberAudit(realmId, actor, action, target, { reason }, 'failure'),
			events: [],
		});
		const leaving = role === null && userId.toLowerCase() === actor.adminId.toLowerCase();
		if (!leaving && !(await mayManageMembers(tx, realmId, actor.adminId)))
			return refuse('forbidden');
		if (current === undefined) return refuse('not_found');
		if (current.role === 'owner' && role !== 'owner') {
			const otherOwners = tx
				.select({ id: realmMembers.userId })
				.from(realmMembers)
				.where(
					and(
						eq(realmMembers.realmId, realmId),
						eq(realmMembers.role, 'owner'),
						ne(realmMembers.userId, userId),
					),
				);
			const others = await tx
				.select({ id: users.id })
				.from(users)
				.where(and(inArray(users.id, otherOwners), eq(users.status, 'active')))
				.limit(1)
				// Or the other one could be disabled at this moment.
				.for('share');
			if (others.length === 0) return refuse('last_owner');
		}
		// Or they could come back through one that they sent to another address of theirs, or one to their own.
		const theirAddress = tx
			.select({ email: users.email })
			.from(users)
			.where(eq(users.id, userId));
		const closed =
			role === 'owner'
				? {}
				: await withdrawInvitations(
						tx,
						and(
							eq(realmInvitations.realmId, realmId),
							or(
								eq(realmInvitations.invitedBy, userId),
								role === null
									? inArray(realmInvitations.email, theirAddress)
									: undefined,
							),
						),
					);
		await (role === null
			? tx.delete(realmMembers).where(them)
			: tx.update(realmMembers).set({ role }).where(them));
		return {
			result: { ok: true },
			audit: memberAudit(realmId, actor, action, target, {
				from: current.role,
				...(role === null ? {} : { to: role }),
				...closed,
			}),
			events: [],
		};
	});
}

export const setMemberRole = (
	db: Database,
	realmId: string,
	userId: string,
	role: AdminRole,
	actor: AdminActor,
): Promise<MemberResult> => changeMember(db, realmId, userId, actor, 'member.role_changed', role);

/** Their account stays: it is not the organization's. */
export const removeMember = (
	db: Database,
	realmId: string,
	userId: string,
	actor: AdminActor,
): Promise<MemberResult> =>
	changeMember(
		db,
		realmId,
		userId,
		actor,
		userId.toLowerCase() === actor.adminId.toLowerCase() ? 'member.left' : 'member.removed',
		null,
	);
