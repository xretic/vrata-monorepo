// SPDX-License-Identifier: Apache-2.0
// The roles of an organization as a tree, and how high somebody stands in it (ADR-0026). The rules are in
// @vrata/domain; here is what they are asked about.

import {
	ABOVE_ALL,
	outranks,
	ROLE_PERMISSIONS,
	roleTree,
	standingWith,
	type RoleNode,
	type RolePermission,
	type RoleTree,
	type Standing,
} from '@vrata/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { memberRoles, realms, roles, userRoles, users } from '../schema/index.js';
import { findAdminRoles } from './admins.js';
import type { Database } from './audit.js';

export type OrganizationRole = RoleNode;
/** What people see of a role that somebody has. */
export type RoleLabel = Pick<OrganizationRole, 'id' | 'name' | 'color' | 'isOwner'>;

const isPermission = (value: string): value is RolePermission =>
	ROLE_PERMISSIONS.some((permission) => permission === value);

const columns = {
	id: roles.id,
	kind: roles.kind,
	parentId: roles.parentId,
	position: roles.position,
	permissions: roles.permissions,
	isOwner: roles.isOwner,
	name: roles.name,
	color: roles.color,
};

function roleOf(row: {
	readonly id: string;
	readonly kind: string;
	readonly parentId: string | null;
	readonly position: number;
	readonly permissions: readonly string[];
	readonly isOwner: boolean;
	readonly name: string;
	readonly color: string | null;
}): OrganizationRole {
	return {
		...row,
		kind: row.kind === 'group' ? 'group' : 'role',
		// A newer version may have stored one that this one does not know: nobody gets it here.
		permissions: row.permissions.filter(isPermission),
	};
}

/** Throws for a stored tree that is none: nobody gets a right from roles that we cannot read. */
function treeOf(nodes: readonly OrganizationRole[]): RoleTree {
	const tree = roleTree(nodes);
	if (tree === undefined) throw new Error('the stored roles are not a tree');
	return tree;
}

export async function loadRoleTree(db: Database, realmId: string): Promise<RoleTree> {
	const rows = await db.select(columns).from(roles).where(eq(roles.realmId, realmId));
	return treeOf(rows.map(roleOf));
}

/** Of several organizations at once. */
export async function loadRoleTrees(
	db: Database,
	realmIds: readonly string[],
): Promise<ReadonlyMap<string, RoleTree>> {
	if (realmIds.length === 0) return new Map();
	const rows = await db
		.select({ realmId: roles.realmId, ...columns })
		.from(roles)
		.where(inArray(roles.realmId, [...realmIds]));
	return new Map(
		realmIds.map((id) => [
			id,
			treeOf(rows.flatMap(({ realmId, ...row }) => (realmId === id ? [roleOf(row)] : []))),
		]),
	);
}

/** From the strongest, for lists of people. */
export function labelsOf(tree: RoleTree, roleIds: readonly string[]): readonly RoleLabel[] {
	return tree.order
		.filter(({ id }) => roleIds.includes(id))
		.map(({ id, name, color, isOwner }) => ({ id, name, color, isOwner }));
}

/** Role IDs of several people, by user ID as PostgreSQL writes it. */
export async function rolesOfPeople(
	db: Database,
	table: typeof memberRoles | typeof userRoles,
	realmId: string,
	userIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
	const found = new Map<string, string[]>(userIds.map((id) => [id, []]));
	if (userIds.length === 0) return found;
	const rows = await db
		.select({ userId: table.userId, roleId: table.roleId })
		.from(table)
		.where(and(eq(table.realmId, realmId), inArray(table.userId, [...userIds])));
	for (const { userId, roleId } of rows) {
		const theirs = found.get(userId);
		// Somebody without roles stands below everybody, so a role must not get lost here.
		if (theirs === undefined) throw new Error('a role of somebody who was not asked for');
		theirs.push(roleId);
	}
	return found;
}

export async function rolesOfPerson(
	db: Database,
	table: typeof memberRoles | typeof userRoles,
	realmId: string,
	userId: string,
): Promise<readonly string[]> {
	const rows = await db
		.select({ roleId: table.roleId })
		.from(table)
		.where(and(eq(table.realmId, realmId), eq(table.userId, userId)));
	return rows.map(({ roleId }) => roleId);
}

/** What an operator with the role `admin` may do in every organization; the guard of admin-api has the same list. */
export const OPERATOR_ADMIN: readonly RolePermission[] = [
	'view_users',
	'view_audit',
	'manage_applications',
	'manage_users',
	'manage_credentials',
	'manage_organization',
];

/** The roles of an active user of `system` as an operator; undefined for anybody else. Disabling them has to wait. */
async function operatorRoles(tx: Database, userId: string): Promise<readonly string[] | undefined> {
	const system = tx.select({ id: realms.id }).from(realms).where(eq(realms.slug, 'system'));
	const [person] = await tx
		.select({ id: users.id })
		.from(users)
		.where(
			and(inArray(users.realmId, system), eq(users.id, userId), eq(users.status, 'active')),
		)
		.for('share');
	return person && findAdminRoles(tx, userId);
}

/**
 * How high this person stands in the organization for something that needs this permission; undefined when they do
 * not have it. The guard of admin-api has asked before, but a request can wait while they lose a role or their
 * account, so every change asks again.
 *
 * The height comes from the same place as the permission: an operator who is also a small member of the team stands
 * above everybody for what operators may do, and where their role stands for the rest (SEC-ORG-04).
 */
export async function standingFor(
	tx: Database,
	realmId: string,
	tree: RoleTree,
	userId: string,
	need: RolePermission,
): Promise<Standing | undefined> {
	const operator = await operatorRoles(tx, userId);
	if (operator === undefined) return undefined;
	if (operator.includes('owner')) return ABOVE_ALL;
	if (operator.includes('admin') && OPERATOR_ADMIN.includes(need))
		return { rank: -1, permissions: new Set(OPERATOR_ADMIN) };
	const member = standingWith(tree, await rolesOfPerson(tx, memberRoles, realmId, userId));
	return member.permissions.has(need) ? member : undefined;
}

/**
 * Whether this administrator may change something in the realm now, and stands above the user it is about, if there
 * is one (SEC-ORG-04). In `system`, whose roles are not a tree, only an owner among the operators may.
 */
export async function mayChange(
	tx: Database,
	realmId: string,
	adminId: string,
	need: RolePermission,
	userId?: string,
): Promise<boolean> {
	const [realm] = await tx
		.select({ slug: realms.slug })
		.from(realms)
		.where(eq(realms.id, realmId));
	if (realm?.slug === 'system')
		return (await operatorRoles(tx, adminId))?.includes('owner') === true;
	const tree = await loadRoleTree(tx, realmId);
	const standing = await standingFor(tx, realmId, tree, adminId, need);
	if (standing === undefined) return false;
	return (
		userId === undefined ||
		outranks(standing, tree, await rolesOfPerson(tx, userRoles, realmId, userId))
	);
}

/**
 * Locks who changes something and the user it is about. Always in this one order, and before anything else asks for
 * either row: two administrators who change each other, or two requests of one, then wait instead of blocking
 * each other for good.
 */
export function lockUsers(
	tx: Database,
	...ids: readonly string[]
): Promise<readonly { readonly id: string; readonly realmId: string }[]> {
	return tx
		.select({ id: users.id, realmId: users.realmId })
		.from(users)
		.where(inArray(users.id, [...ids]))
		.orderBy(asc(users.id))
		.for('update');
}

/** Whoever changes members, their roles or the roles themselves takes turns: each looks at what the other did. */
export async function lockMembers(tx: Database, realmId: string): Promise<void> {
	const lock = `vrata.realm_members:${realmId}`;
	await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
}

/**
 * The names for the claim `roles` (ADR-0026): what a user of a site has, with the roles inside, from the strongest.
 */
export async function findRoleNames(
	db: Database,
	realmId: string,
	userId: string,
): Promise<readonly string[]> {
	const theirs = await rolesOfPerson(db, userRoles, realmId, userId);
	if (theirs.length === 0) return [];
	const { order } = await loadRoleTree(db, realmId);
	const included = new Set(theirs);
	// Parents come before what is inside them.
	for (const { id, parentId } of order)
		if (parentId !== null && included.has(parentId)) included.add(id);
	return order
		.filter(({ id, kind }) => kind === 'role' && included.has(id))
		.map(({ name }) => name);
}
