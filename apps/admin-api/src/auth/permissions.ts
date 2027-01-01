// SPDX-License-Identifier: Apache-2.0
// Permissions (B1.19, B1.34): fixed roles. Those of an operator (a role in the `system` realm) count for every
// realm, those of a member for one organization (ADR-0024). Custom roles come with RBAC in Phase 3.

import type { AdminAccess, AdminRole } from '@vrata/db';

/**
 * What a route needs, in the realm of its path or, without one, as an operator. `signed_in` is for what belongs
 * to the caller alone: any active account of the `system` realm, so the route itself must not show more.
 */
export type Permission = 'signed_in' | 'read' | 'write' | 'manage_members' | 'manage_admins';

const OPERATOR: Readonly<Record<AdminRole, readonly Permission[]>> = Object.freeze({
	viewer: ['read'],
	admin: ['read', 'write'],
	owner: ['read', 'write', 'manage_members', 'manage_admins'],
});

const MEMBER: Readonly<Record<AdminRole, readonly Permission[]>> = Object.freeze({
	viewer: ['read'],
	admin: ['read', 'write'],
	owner: ['read', 'write', 'manage_members'],
});

export function permissionsOf({
	roles,
	member,
}: Pick<AdminAccess, 'roles' | 'member'>): ReadonlySet<Permission> {
	return new Set([
		...roles.flatMap((role) => OPERATOR[role]),
		...(member === undefined ? [] : MEMBER[member]),
	]);
}

/** The realm whose users are the administrators; its configuration is theirs to protect. */
export const SYSTEM_REALM = 'system';

/**
 * What a route really needs in a realm. Changing the `system` realm (its clients, such as the
 * console, and its users, who are the administrators) is managing administrators: an `admin`
 * could otherwise redirect the console's codes to itself or disable every owner.
 */
export function requiredPermission(declared: Permission, realm: unknown): Permission {
	const system = typeof realm === 'string' && realm.toLowerCase() === SYSTEM_REALM;
	return isWrite(declared) && system ? 'manage_admins' : declared;
}

/** Everything but reading changes state, so it needs a second factor. */
export function isWrite(permission: Permission): boolean {
	return permission !== 'read' && permission !== 'signed_in';
}
