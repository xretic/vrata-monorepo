// SPDX-License-Identifier: Apache-2.0
// What somebody has changed in the form of a role and not saved yet. Only that is sent, so a page that was open for a
// while does not put back what somebody else has changed since (ADR-0026).

import type { RolePermission, RoleUpdateRequest } from '@vrata/contracts/admin';

export interface RoleEdit {
	readonly name?: string | undefined;
	readonly color?: string | undefined;
	readonly grant: readonly RolePermission[];
	readonly revoke: readonly RolePermission[];
}

export const NO_EDIT: RoleEdit = { grant: [], revoke: [] };

interface EditedRole {
	readonly name: string;
	readonly color: string | null;
	readonly permissions: readonly string[];
}

/** The role as the form shows it: what the server says now, with the changes. */
export function withEdit(role: EditedRole, { name, color, grant, revoke }: RoleEdit): EditedRole {
	const kept = role.permissions.filter((one) => !revoke.some((gone) => gone === one));
	return {
		name: name ?? role.name,
		color: color ?? role.color,
		permissions: [...new Set([...kept, ...grant])],
	};
}

/** Turns one permission on or off. Doing it twice leaves nothing to send. */
export function togglePermission(
	role: EditedRole,
	edit: RoleEdit,
	permission: RolePermission,
): RoleEdit {
	const without = (list: readonly RolePermission[]) => list.filter((one) => one !== permission);
	const untouched = { ...edit, grant: without(edit.grant), revoke: without(edit.revoke) };
	const isOn = withEdit(role, edit).permissions.includes(permission);
	if (isOn === role.permissions.includes(permission))
		return isOn
			? { ...untouched, revoke: [...untouched.revoke, permission] }
			: { ...untouched, grant: [...untouched.grant, permission] };
	return untouched;
}

export function requestOf({ name, color, grant, revoke }: RoleEdit): RoleUpdateRequest {
	return {
		...(name !== undefined && { name }),
		...(color !== undefined && { color }),
		...(grant.length > 0 && { grant: [...grant] }),
		...(revoke.length > 0 && { revoke: [...revoke] }),
	};
}
