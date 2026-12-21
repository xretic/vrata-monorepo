// SPDX-License-Identifier: Apache-2.0
// Phase 1 permissions (B1.19): fixed roles of the `system` realm, valid for every realm. Per-realm
// permissions (`realm:{id}:clients:write`) and custom roles come with RBAC in Phase 3.

import type { AdminRole } from '@vrata/db';

export type Permission = 'read' | 'write' | 'manage_admins';

const ROLE_PERMISSIONS: Readonly<Record<AdminRole, readonly Permission[]>> = Object.freeze({
  viewer: ['read'],
  admin: ['read', 'write'],
  owner: ['read', 'write', 'manage_admins'],
});

export function permissionsOf(roles: readonly AdminRole[]): ReadonlySet<Permission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]));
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
  return declared === 'write' && system ? 'manage_admins' : declared;
}

/** Everything but `read` changes state, so it needs a second factor. */
export function isWrite(permission: Permission): boolean {
  return permission !== 'read';
}
