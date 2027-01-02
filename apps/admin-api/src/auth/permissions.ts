// SPDX-License-Identifier: Apache-2.0
// Permissions (B1.19, B1.34, ADR-0026). Operators (people with a role in the `system` realm) have fixed ones that
// count for every realm. Members have those of their roles in one organization, which its owner makes.

import type { RolePermission } from '@vrata/contracts/admin';
import { OPERATOR_ADMIN, type AdminAccess, type AdminRole } from '@vrata/db';

/**
 * What a route needs, in the realm of its path or, without one, as an operator. `signed_in` is for what belongs
 * to the caller alone: any active account of the `system` realm, so the route itself must not show more. `read` is
 * what everybody in the team has: the organization, its applications, its people and its roles.
 */
export type Permission = 'signed_in' | 'read' | RolePermission | 'manage_admins';

const LOOKING: readonly Permission[] = ['signed_in', 'read', 'view_users', 'view_audit'];

const OPERATOR: Readonly<Record<AdminRole, readonly Permission[]>> = Object.freeze({
	viewer: ['read', 'view_users', 'view_audit'],
	admin: ['read', ...OPERATOR_ADMIN],
	owner: ['read', ...OPERATOR_ADMIN, 'manage_members', 'manage_roles', 'manage_admins'],
});

export function permissionsOf({
	roles,
	member,
}: Pick<AdminAccess, 'roles' | 'member'>): ReadonlySet<Permission> {
	return new Set([
		...roles.flatMap((role) => OPERATOR[role]),
		...(member === undefined ? [] : (['read', ...member.permissions] as const)),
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

/** Everything but looking changes state, so it needs a second factor. */
export function isWrite(permission: Permission): boolean {
	return !LOOKING.includes(permission);
}
