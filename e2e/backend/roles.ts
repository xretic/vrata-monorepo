// SPDX-License-Identifier: Apache-2.0
// The roles of the organizations, in memory, with the rules of the real thing (@vrata/domain).
import {
	ABOVE_ALL,
	mayGrant,
	mayRearrange,
	outranks,
	roleTree,
	standingWith,
	type RoleNode,
	type RolePermission,
	type Standing,
} from '@vrata/domain';

export interface StoredRole extends RoleNode {
	readonly name: string;
	readonly color: string | null;
}

const firstRoles = (): StoredRole[] => {
	const role = (
		name: string,
		position: number,
		permissions: readonly RolePermission[],
	): StoredRole => ({
		id: crypto.randomUUID(),
		kind: 'role',
		parentId: null,
		position,
		permissions,
		isOwner: position === 0,
		name,
		color: null,
	});
	return [
		role('Owner', 0, []),
		role('Administrator', 1, [
			'view_users',
			'view_audit',
			'manage_applications',
			'manage_users',
			'manage_credentials',
		]),
		role('Viewer', 2, ['view_users', 'view_audit']),
	];
};

const roles = new Map<string, readonly StoredRole[]>();

export function rolesOf(realm: string): readonly StoredRole[] {
	const stored = roles.get(realm) ?? firstRoles();
	roles.set(realm, stored);
	return stored;
}

export function treeOf(nodes: readonly StoredRole[]) {
	const tree = roleTree(nodes);
	if (tree === undefined) throw new Error('not a tree');
	return tree;
}

export const ownerRole = (realm: string) => treeOf(rolesOf(realm)).order[0]?.id ?? '';

export const labelsOf = (realm: string, ids: readonly string[]) =>
	treeOf(rolesOf(realm))
		.order.filter(({ id }) => ids.includes(id))
		.map(({ id, name, color, isOwner }) => ({ id, name, color, isOwner }));

/** An operator who may change things stands above every organization. */
export function standingOf(realm: string, held: readonly string[], isOperator: boolean): Standing {
	return isOperator ? ABOVE_ALL : standingWith(treeOf(rolesOf(realm)), held);
}

export const isBelow = (realm: string, standing: Standing, held: readonly string[]) =>
	outranks(standing, treeOf(rolesOf(realm)), held);
export const isGrantable = (realm: string, standing: Standing, id: string) =>
	mayGrant(standing, treeOf(rolesOf(realm)), id);

/** False when it is not allowed, undefined when the result would be no tree or has a name twice. */
export function replaceRoles(
	realm: string,
	standing: Standing,
	next: readonly StoredRole[],
): boolean | undefined {
	const numbered = next.map((role, position) => ({ ...role, position }));
	const after = roleTree(numbered);
	const names = new Set(next.map(({ name }) => name.toLowerCase()));
	if (after === undefined || names.size !== next.length) return undefined;
	if (!mayRearrange(standing, treeOf(rolesOf(realm)), after)) return false;
	roles.set(realm, after.order);
	return true;
}
