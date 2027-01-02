// SPDX-License-Identifier: Apache-2.0
// Roles of an organization (ADR-0026, SEC-ORG-04): one tree, read from the top. Whatever stands higher outranks
// everything below it. A role includes the permissions of the roles inside it; a group only keeps roles together.
// Nobody changes, gives or takes a role at their own height or above, and nobody passes on a permission that they
// do not have themselves. The role of the owner is always first and has everything.

export const ROLE_PERMISSIONS = [
	'view_users',
	'view_audit',
	'manage_applications',
	'manage_users',
	/** Passwords, addresses and second factors: whoever has it can get into any account of the organization. */
	'manage_credentials',
	'manage_members',
	'manage_roles',
	'manage_organization',
] as const;
export type RolePermission = (typeof ROLE_PERMISSIONS)[number];

export const ROLE_LIMITS = Object.freeze({
	/** Roles and groups of one organization. */
	count: 100,
	/** Levels of the tree. */
	depth: 6,
});

export interface RoleNode {
	readonly id: string;
	readonly kind: 'role' | 'group';
	readonly parentId: string | null;
	/** Among those with the same parent, from the top. */
	readonly position: number;
	/** Given to the role itself; empty for a group. */
	readonly permissions: readonly RolePermission[];
	readonly isOwner: boolean;
	/** What sites read, so it is part of what a role is. */
	readonly name: string;
	readonly color: string | null;
}

export interface RoleTree<T extends RoleNode = RoleNode> {
	/** From the strongest to the weakest. */
	readonly order: readonly T[];
	/** Place in `order`; undefined for a role of somebody else. */
	rankOf(id: string): number | undefined;
	/** With those of every role inside. */
	permissionsOf(id: string): ReadonlySet<RolePermission>;
}

/** How high somebody stands in an organization, and what they may do there. */
export interface Standing {
	/** Of their highest role. -1 above every role, Infinity without one. */
	readonly rank: number;
	readonly permissions: ReadonlySet<RolePermission>;
}

/** An owner of the organization, or an operator of the installation. */
export const ABOVE_ALL: Standing = Object.freeze({
	rank: -1,
	permissions: new Set(ROLE_PERMISSIONS),
});

/** Undefined when the nodes are no tree: an unknown parent, a loop, too deep, too many, or no owner on top. */
export function roleTree<T extends RoleNode>(nodes: readonly T[]): RoleTree<T> | undefined {
	if (nodes.length > ROLE_LIMITS.count) return undefined;
	const children = new Map<string | null, T[]>();
	for (const node of nodes) {
		const siblings = children.get(node.parentId) ?? [];
		siblings.push(node);
		children.set(node.parentId, siblings);
	}
	const order: T[] = [];
	const effective = new Map<string, ReadonlySet<RolePermission>>();
	const visit = (parentId: string | null, depth: number): RolePermission[] => {
		if (depth > ROLE_LIMITS.depth) return [];
		const inside = (children.get(parentId) ?? []).toSorted(
			(a, b) => a.position - b.position || (a.id < b.id ? -1 : 1),
		);
		return inside.flatMap((node) => {
			order.push(node);
			const own = node.isOwner ? ROLE_PERMISSIONS : node.permissions;
			const all = new Set([...own, ...visit(node.id, depth + 1)]);
			effective.set(node.id, all);
			return [...all];
		});
	};
	visit(null, 1);
	// Whatever hangs on an unknown parent, in a loop or too deep was never reached.
	if (order.length !== nodes.length) return undefined;
	const [first, ...rest] = order;
	if (
		first?.isOwner !== true ||
		first.kind !== 'role' ||
		(children.get(first.id) ?? []).length > 0
	)
		return undefined;
	if (rest.some((node) => node.isOwner || (node.kind === 'group' && node.permissions.length > 0)))
		return undefined;
	const ranks = new Map(order.map((node, rank) => [node.id, rank]));
	return {
		order,
		rankOf: (id) => ranks.get(id),
		permissionsOf: (id) => effective.get(id) ?? new Set(),
	};
}

/** Of somebody with these roles. */
export function standingWith(tree: RoleTree, roleIds: readonly string[]): Standing {
	const held = tree.order.filter(({ id }) => roleIds.includes(id));
	const [highest] = held;
	if (highest === undefined) return { rank: Infinity, permissions: new Set() };
	if (highest.isOwner) return ABOVE_ALL;
	return {
		rank: tree.rankOf(highest.id) ?? Infinity,
		permissions: new Set(held.flatMap(({ id }) => [...tree.permissionsOf(id)])),
	};
}

/** Whether somebody may manage a person with these roles. Equals may not manage each other, except owners. */
export function outranks({ rank }: Standing, tree: RoleTree, roleIds: readonly string[]): boolean {
	return roleIds.every((id) => rank < (tree.rankOf(id) ?? -Infinity));
}

const includes = <T>(all: ReadonlySet<T>, some: ReadonlySet<T>): boolean =>
	[...some].every((one) => all.has(one));

/** Of the roles inside this one, at every level: whoever has it has them too (the claim `roles`). */
function namesIn({ order }: RoleTree, id: string): ReadonlySet<string> {
	const inside = new Set([id]);
	// Parents come before what is inside them.
	const roles = order.filter((node) => {
		if (node.parentId === null || !inside.has(node.parentId)) return false;
		inside.add(node.id);
		return node.kind === 'role';
	});
	return new Set(roles.map(({ name }) => name));
}

/** Whether somebody may give this role to a person. Groups are not for people. */
export function mayGrant(standing: Standing, tree: RoleTree, roleId: string): boolean {
	const rank = tree.rankOf(roleId);
	return (
		rank !== undefined &&
		tree.order[rank]?.kind === 'role' &&
		standing.rank < rank &&
		includes(standing.permissions, tree.permissionsOf(roleId))
	);
}

/**
 * Whether somebody may turn one tree into the other: create, change, move or delete roles. What stands at their
 * height or above stays as it is, also in what it includes, and no role gains a permission that they lack.
 */
export function mayRearrange(standing: Standing, before: RoleTree, after: RoleTree): boolean {
	const fixed = before.order.slice(0, standing.rank === Infinity ? undefined : standing.rank + 1);
	const stays = fixed.every((node, rank) => {
		const now = after.order[rank];
		return (
			now?.id === node.id &&
			now.parentId === node.parentId &&
			now.name === node.name &&
			now.color === node.color &&
			sameSet(new Set(now.permissions), new Set(node.permissions)) &&
			sameSet(after.permissionsOf(node.id), before.permissionsOf(node.id)) &&
			// Sites read the names of what is inside too. One may go, with its role; none may come.
			includes(namesIn(before, node.id), namesIn(after, node.id))
		);
	});
	return (
		stays &&
		after.order.every(({ id }) => {
			const had = before.permissionsOf(id);
			const gained = [...after.permissionsOf(id)].filter(
				(permission) => !had.has(permission),
			);
			return includes(standing.permissions, new Set(gained));
		})
	);
}

function sameSet(a: ReadonlySet<RolePermission>, b: ReadonlySet<RolePermission>): boolean {
	return a.size === b.size && includes(a, b);
}
