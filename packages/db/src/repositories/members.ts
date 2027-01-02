// SPDX-License-Identifier: Apache-2.0
// The people who work in an organization (ADR-0024). Every change is audited in it, and one active owner always
// stays: without one nobody could invite anybody, and only an operator could help.

import { mayGrant, outranks } from '@vrata/domain';
import { and, asc, eq, gt, inArray, or, type SQL } from 'drizzle-orm';
import { memberRoles, realmInvitations, realmMembers, users } from '../schema/index.js';
import type { AuditEventInput, Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { withEvents } from './outbox.js';
import {
	labelsOf,
	loadRoleTree,
	lockMembers,
	lockUsers,
	rolesOfPeople,
	rolesOfPerson,
	standingFor,
	type RoleLabel,
} from './role-tree.js';

export interface RealmMember {
	readonly userId: string;
	readonly email: string;
	readonly displayName: string | null;
	readonly avatar: string | null;
	/** From the strongest. */
	readonly roles: readonly RoleLabel[];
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
	const tree = await loadRoleTree(db, realmId);
	const held = await rolesOfPeople(
		db,
		memberRoles,
		realmId,
		rows.map(({ userId }) => userId),
	);
	return rows.map((member) => ({
		...member,
		roles: labelsOf(tree, held.get(member.userId) ?? []),
	}));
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

/** The previous version of admin-api reads this column. It knows three roles; anything but an owner may look only. */
export const legacyRole = (isOwner: boolean) => (isOwner ? 'owner' : 'viewer');

function changeMember(
	db: Database,
	realmId: string,
	memberId: string,
	actor: AdminActor,
	action: string,
	/** The roles they have afterwards; null takes them out. */
	roleIds: readonly string[] | null,
): Promise<MemberResult> {
	// As PostgreSQL writes it: it is compared with IDs from there.
	const userId = memberId.toLowerCase();
	const target = { type: 'member', id: userId } as const;
	return withEvents<MemberResult>(db, async (tx) => {
		await lockMembers(tx, realmId);
		const them = and(eq(realmMembers.realmId, realmId), eq(realmMembers.userId, userId));
		const tree = await loadRoleTree(tx, realmId);
		const ownerRole = tree.order[0]?.id ?? '';
		const owners = await tx
			.select({ userId: memberRoles.userId })
			.from(memberRoles)
			.where(and(eq(memberRoles.realmId, realmId), eq(memberRoles.roleId, ownerRole)));
		// Everybody whom this asks about, at once: somebody may be disabling one of them at this moment.
		await lockUsers(tx, actor.adminId, userId, ...owners.map((owner) => owner.userId));
		const [member] = await tx
			.select({ userId: realmMembers.userId })
			.from(realmMembers)
			.where(them);
		const refuse = (reason: 'forbidden' | 'not_found' | 'last_owner') => ({
			result: { ok: false as const, reason },
			audit: memberAudit(realmId, actor, action, target, { reason }, 'failure'),
			events: [],
		});
		const isSelf = userId === actor.adminId.toLowerCase();
		const leaving = roleIds === null && isSelf;
		const standing = await standingFor(tx, realmId, tree, actor.adminId, 'manage_members');
		if (!leaving && standing === undefined) return refuse('forbidden');
		if (member === undefined) return refuse('not_found');
		const current = await rolesOfPerson(tx, memberRoles, realmId, userId);
		const wanted = roleIds ?? [];
		if (wanted.some((id) => tree.rankOf(id) === undefined)) return refuse('not_found');
		const added = wanted.filter((id) => !current.includes(id));
		const removed = current.filter((id) => !wanted.includes(id));
		// SEC-ORG-04: only people below, except for the own lower roles; and only roles that one could have given.
		if (
			!leaving &&
			(standing === undefined ||
				!outranks(standing, tree, isSelf ? removed : current) ||
				!added.every((id) => mayGrant(standing, tree, id)))
		)
			return refuse('forbidden');
		if (removed.includes(ownerRole)) {
			const others = owners.filter((owner) => owner.userId !== userId);
			const active = await tx.$count(
				users,
				and(
					inArray(
						users.id,
						others.map((owner) => owner.userId),
					),
					eq(users.status, 'active'),
				),
			);
			if (active === 0) return refuse('last_owner');
		}
		// Or they could come back through one that they sent to another address of theirs, or one to their own.
		const theirAddress = tx
			.select({ email: users.email })
			.from(users)
			.where(eq(users.id, userId));
		const closed =
			removed.length === 0 && roleIds !== null
				? {}
				: await withdrawInvitations(
						tx,
						and(
							eq(realmInvitations.realmId, realmId),
							or(
								eq(realmInvitations.invitedBy, userId),
								roleIds === null
									? inArray(realmInvitations.email, theirAddress)
									: undefined,
							),
						),
					);
		if (roleIds === null) await tx.delete(realmMembers).where(them);
		else {
			if (removed.length > 0)
				await tx
					.delete(memberRoles)
					.where(
						and(
							eq(memberRoles.realmId, realmId),
							eq(memberRoles.userId, userId),
							inArray(memberRoles.roleId, removed),
						),
					);
			if (added.length > 0)
				await tx
					.insert(memberRoles)
					.values(added.map((roleId) => ({ realmId, userId, roleId })));
			await tx
				.update(realmMembers)
				.set({ role: legacyRole(wanted.includes(ownerRole)) })
				.where(them);
		}
		return {
			result: { ok: true },
			audit: memberAudit(realmId, actor, action, target, {
				...(roleIds === null ? { roles: current } : { added, removed }),
				...closed,
			}),
			events: [],
		};
	});
}

/** Replaces the roles of a member. Without any they may look at the applications and the team, nothing more. */
export const setMemberRoles = (
	db: Database,
	realmId: string,
	userId: string,
	roleIds: readonly string[],
	actor: AdminActor,
): Promise<MemberResult> =>
	changeMember(db, realmId, userId, actor, 'member.role_changed', [...new Set(roleIds)]);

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
