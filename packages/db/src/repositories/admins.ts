// SPDX-License-Identifier: Apache-2.0
// Who may use admin-api (B1.19, ADR-0024): operators, users of the `system` realm with a fixed role that counts
// for every realm, and members, users of the `system` realm with roles in single organizations (access.ts).
// Read on every admin-api request, so disabling a user or removing a role takes effect at once.

import { and, eq, inArray } from 'drizzle-orm';
import { realms, roles, userRoles, users } from '../schema/index.js';
import type { Database } from './audit.js';

export const ADMIN_ROLES = ['owner', 'admin', 'viewer'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The admin roles of an active `system` realm user; empty for anyone else (unknown, disabled,
 * another realm's user, or a malformed id).
 */
export async function findAdminRoles(db: Database, userId: string): Promise<readonly AdminRole[]> {
	if (!UUID.test(userId)) return [];
	const rows = await db
		.select({ name: roles.name })
		.from(userRoles)
		.innerJoin(users, and(eq(users.id, userRoles.userId), eq(users.realmId, userRoles.realmId)))
		.innerJoin(roles, and(eq(roles.id, userRoles.roleId), eq(roles.realmId, userRoles.realmId)))
		.innerJoin(realms, eq(realms.id, userRoles.realmId))
		.where(
			and(
				eq(realms.slug, 'system'),
				eq(users.id, userId),
				eq(users.status, 'active'),
				inArray(roles.name, [...ADMIN_ROLES]),
			),
		);
	return Object.freeze(ADMIN_ROLES.filter((role) => rows.some((row) => row.name === role)));
}
