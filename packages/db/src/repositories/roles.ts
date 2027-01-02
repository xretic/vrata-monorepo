// SPDX-License-Identifier: Apache-2.0
// Creating, changing, moving and deleting the roles of an organization, and giving them to users of its sites
// (ADR-0026, SEC-ORG-04). Every change is made on the whole tree and then checked as a whole, so that no way of
// moving roles around gives somebody more than they have. Roles of members are in members.ts.

import { mayGrant, mayRearrange, outranks, roleTree, type RolePermission } from '@vrata/domain';
import { and, count, eq, inArray } from 'drizzle-orm';
import { memberRoles, realmInvitations, roles, userRoles } from '../schema/index.js';
import type { Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { withEvents } from './outbox.js';
import {
	loadRoleTree,
	lockMembers,
	lockUsers,
	rolesOfPerson,
	standingFor,
	type OrganizationRole,
} from './role-tree.js';
import { withdrawInvitations } from './members.js';

export interface RoleSpec {
	readonly name: string;
	readonly color: string | null;
	readonly permissions: readonly RolePermission[];
}

/** What is left out stays as it is at the moment of the change. */
export interface RoleChange {
	readonly name?: string | undefined;
	readonly color?: string | null | undefined;
	readonly grant?: readonly RolePermission[] | undefined;
	readonly revoke?: readonly RolePermission[] | undefined;
}

export interface RoleListItem extends OrganizationRole {
	/** How many have it directly. */
	readonly members: number;
	readonly users: number;
	/** Stands below the caller: they may change it and the people who have nothing higher, if they may do that at all. */
	readonly below: boolean;
	/** The caller may give it to somebody. */
	readonly grantable: boolean;
}

type RoleRefusal =
	/** Not allowed to, or not for a role that stands this high. */
	| 'forbidden'
	| 'not_found'
	| 'name_taken'
	/** Not the same roles as the stored ones, a loop, or beyond the limits. */
	| 'invalid';
export type RoleResult =
	| { readonly ok: true; readonly id: string }
	| { readonly ok: false; readonly reason: RoleRefusal };

/** From the strongest to the weakest. */
export async function listRoles(
	db: Database,
	realmId: string,
	/** Who asks. */
	adminId: string,
	/** What for: an operator can stand high above the users and low in the team. */
	about: 'team' | 'users' = 'team',
): Promise<readonly RoleListItem[]> {
	const tree = await loadRoleTree(db, realmId);
	const standing =
		about === 'users'
			? await standingFor(db, realmId, tree, adminId, 'manage_users')
			: ((await standingFor(db, realmId, tree, adminId, 'manage_roles')) ??
				(await standingFor(db, realmId, tree, adminId, 'manage_members')));
	const holders = async (table: typeof memberRoles | typeof userRoles) =>
		new Map(
			(
				await db
					.select({ roleId: table.roleId, people: count() })
					.from(table)
					.where(eq(table.realmId, realmId))
					.groupBy(table.roleId)
			).map(({ roleId, people }) => [roleId, people]),
		);
	const members = await holders(memberRoles);
	const people = await holders(userRoles);
	return tree.order.map((role) => ({
		...role,
		below: standing !== undefined && outranks(standing, tree, [role.id]),
		grantable: standing !== undefined && mayGrant(standing, tree, role.id),
		members: members.get(role.id) ?? 0,
		users: people.get(role.id) ?? 0,
	}));
}

interface Plan {
	/** Every role and group as they should be afterwards; positions count within the same parent. */
	readonly after: readonly OrganizationRole[];
	readonly targetId: string;
	readonly details: Record<string, unknown>;
}

/** Runs a change of the tree: plans it, checks it as a whole, then writes the difference. */
function rearrange(
	db: Database,
	realmId: string,
	actor: AdminActor,
	action: string,
	plan: (before: readonly OrganizationRole[]) => Plan | 'not_found' | 'invalid',
): Promise<RoleResult> {
	return withEvents<RoleResult>(db, async (tx) => {
		await lockMembers(tx, realmId);
		const audit = (
			outcome: 'success' | 'failure',
			details: Record<string, unknown>,
			targetId?: string,
		) => ({
			realmId,
			actorType: 'admin' as const,
			actorId: actor.adminId,
			action,
			...(targetId === undefined ? {} : { targetType: 'role', targetId }),
			outcome,
			details,
			...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
		});
		const refuse = (reason: RoleRefusal) => ({
			result: { ok: false as const, reason },
			audit: audit('failure', { reason }),
			events: [],
		});
		const before = await loadRoleTree(tx, realmId);
		const standing = await standingFor(tx, realmId, before, actor.adminId, 'manage_roles');
		if (standing === undefined) return refuse('forbidden');
		const planned = plan(before.order);
		if (typeof planned === 'string') return refuse(planned);
		const after = roleTree(planned.after);
		if (after === undefined) return refuse('invalid');
		if (!mayRearrange(standing, before, after)) return refuse('forbidden');
		const names = new Set(planned.after.map(({ name }) => name.toLowerCase()));
		if (names.size !== planned.after.length) return refuse('name_taken');

		const old = new Map(before.order.map((role) => [role.id, role]));
		const added = planned.after.filter(({ id }) => !old.has(id));
		const gone = before.order.filter(({ id }) => after.rankOf(id) === undefined);
		let { targetId } = planned;
		for (const role of added) {
			const { id: placeholder, ...values } = valuesOf(role);
			const [row] = await tx
				.insert(roles)
				.values({ realmId, ...values })
				.returning({ id: roles.id });
			if (row === undefined) throw new Error('role insert returned nothing');
			if (targetId === placeholder) targetId = row.id;
		}
		for (const role of planned.after) {
			const previous = old.get(role.id);
			if (previous === undefined || sameRole(previous, role)) continue;
			await tx
				.update(roles)
				.set(valuesOf(role))
				.where(and(eq(roles.realmId, realmId), eq(roles.id, role.id)));
		}
		let closed = {};
		if (gone.length > 0) {
			const ids = gone.map(({ id }) => id);
			closed = await withdrawInvitations(
				tx,
				and(eq(realmInvitations.realmId, realmId), inArray(realmInvitations.roleId, ids)),
			);
			await tx.delete(roles).where(and(eq(roles.realmId, realmId), inArray(roles.id, ids)));
		}
		return {
			result: { ok: true, id: targetId },
			audit: audit('success', { ...planned.details, ...closed }, targetId),
			events: [],
		};
	});
}

const valuesOf = ({
	id,
	name,
	color,
	kind,
	parentId,
	position,
	permissions,
}: OrganizationRole) => ({
	id,
	name,
	color,
	kind,
	parentId,
	position,
	permissions: [...permissions],
});

const sameRole = (a: OrganizationRole, b: OrganizationRole) =>
	JSON.stringify(valuesOf(a)) === JSON.stringify(valuesOf(b));

/** Stands for the ID that the database gives. */
const NEW_ROLE = 'new';

/** At the very bottom, outside of every group: from there it can be moved up as far as its creator stands. */
export function createRole(
	db: Database,
	realmId: string,
	input: RoleSpec & { readonly kind: OrganizationRole['kind'] },
	actor: AdminActor,
): Promise<RoleResult> {
	return rearrange(db, realmId, actor, 'role.created', (before) => {
		const last = Math.max(
			...before.filter(({ parentId }) => parentId === null).map(({ position }) => position),
		);
		const role = { id: NEW_ROLE, ...input, parentId: null, position: last + 1, isOwner: false };
		return {
			after: [...before, role],
			targetId: NEW_ROLE,
			details: { name: input.name, kind: input.kind, permissions: input.permissions },
		};
	});
}

export function updateRole(
	db: Database,
	realmId: string,
	roleId: string,
	{ name, color, grant = [], revoke = [] }: RoleChange,
	actor: AdminActor,
): Promise<RoleResult> {
	return rearrange(db, realmId, actor, 'role.updated', (before) => {
		const role = before.find(({ id }) => id === roleId);
		if (role === undefined) return 'not_found';
		// The owner's role is what it is.
		if (role.isOwner) return 'invalid';
		const added = grant.filter((one) => !role.permissions.includes(one));
		const removed = role.permissions.filter((one) => revoke.includes(one));
		const changed = {
			...role,
			name: name ?? role.name,
			color: color === undefined ? role.color : color,
			permissions: [
				...role.permissions.filter((one) => !removed.includes(one)),
				...new Set(added),
			],
		};
		return {
			after: before.map((one) => (one === role ? changed : one)),
			targetId: roleId,
			details: {
				...(changed.name === role.name ? {} : { name: changed.name }),
				...(added.length === 0 ? {} : { added }),
				...(removed.length === 0 ? {} : { removed }),
			},
		};
	});
}

/** What was inside moves up to where the role was. Whoever had it loses it. */
export function deleteRole(
	db: Database,
	realmId: string,
	roleId: string,
	actor: AdminActor,
): Promise<RoleResult> {
	return rearrange(db, realmId, actor, 'role.deleted', (before) => {
		const role = before.find(({ id }) => id === roleId);
		if (role === undefined) return 'not_found';
		if (role.isOwner) return 'invalid';
		// The list is in the order of the tree, so what was inside comes right where the role was.
		const rest = before
			.filter((one) => one !== role)
			.map((one) => (one.parentId === roleId ? { ...one, parentId: role.parentId } : one));
		return { after: numbered(rest), targetId: roleId, details: { name: role.name } };
	});
}

/** Puts every role and group where the list says: from the strongest, each with what it is inside of. */
export function arrangeRoles(
	db: Database,
	realmId: string,
	places: readonly { readonly id: string; readonly parentId: string | null }[],
	/** The role that was moved, for the audit log. */
	movedId: string,
	actor: AdminActor,
): Promise<RoleResult> {
	return rearrange(db, realmId, actor, 'role.moved', (before) => {
		const known = new Map(before.map((role) => [role.id, role]));
		const listed = new Set(places.map(({ id }) => id));
		// Somebody else created or deleted one meanwhile: this list would undo that.
		if (listed.size !== places.length || listed.size !== known.size || !known.has(movedId))
			return 'invalid';
		const after = places.flatMap(({ id, parentId }) => {
			const role = known.get(id);
			return role === undefined ? [] : [{ ...role, parentId }];
		});
		if (after.length !== known.size) return 'invalid';
		return { after: numbered(after), targetId: movedId, details: {} };
	});
}

/** Positions from the order of the list. */
const numbered = (list: readonly OrganizationRole[]): readonly OrganizationRole[] =>
	list.map((role, position) => ({ ...role, position }));

export type UserRolesResult =
	{ readonly ok: true } | { readonly ok: false; readonly reason: 'forbidden' | 'not_found' };

/** Replaces the roles of a user of a site. They say nothing about the console, where users do not exist. */
export function setUserRoles(
	db: Database,
	realmId: string,
	userId: string,
	given: readonly string[],
	actor: AdminActor,
): Promise<UserRolesResult> {
	const roleIds = [...new Set(given)];
	return withEvents<UserRolesResult>(db, async (tx) => {
		await lockMembers(tx, realmId);
		const audit = (outcome: 'success' | 'failure', details: Record<string, unknown>) => ({
			realmId,
			actorType: 'admin' as const,
			actorId: actor.adminId,
			action: 'user.roles_changed',
			targetType: 'user',
			targetId: userId,
			outcome,
			details,
			...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
		});
		const refuse = (reason: 'forbidden' | 'not_found') => ({
			result: { ok: false as const, reason },
			audit: audit('failure', { reason }),
			events: [],
		});
		const locked = await lockUsers(tx, actor.adminId, userId);
		const tree = await loadRoleTree(tx, realmId);
		const standing = await standingFor(tx, realmId, tree, actor.adminId, 'manage_users');
		if (standing === undefined) return refuse('forbidden');
		const exists = locked.some(
			(row) => row.id === userId.toLowerCase() && row.realmId === realmId,
		);
		if (!exists || roleIds.some((id) => tree.rankOf(id) === undefined))
			return refuse('not_found');
		const current = await rolesOfPerson(tx, userRoles, realmId, userId);
		const added = roleIds.filter((id) => !current.includes(id));
		const removed = current.filter((id) => !roleIds.includes(id));
		const isOwner = (id: string) => tree.order.some((role) => role.id === id && role.isOwner);
		if (
			!outranks(standing, tree, current) ||
			!added.every((id) => mayGrant(standing, tree, id) && !isOwner(id))
		)
			return refuse('forbidden');
		if (removed.length > 0)
			await tx
				.delete(userRoles)
				.where(
					and(
						eq(userRoles.realmId, realmId),
						eq(userRoles.userId, userId),
						inArray(userRoles.roleId, removed),
					),
				);
		if (added.length > 0)
			await tx.insert(userRoles).values(added.map((roleId) => ({ realmId, userId, roleId })));
		return {
			result: { ok: true as const },
			audit: audit('success', { added, removed }),
			events: [],
		};
	});
}
