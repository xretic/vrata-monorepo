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

/** Everything but `read` changes state, so it needs a second factor. */
export function isWrite(permission: Permission): boolean {
  return permission !== 'read';
}
