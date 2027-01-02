// SPDX-License-Identifier: Apache-2.0
// What somebody may do in the console (B1.19, ADR-0024, ADR-0026), read on every request of admin-api.

import { standingWith, type RolePermission } from '@vrata/domain';
import { and, eq, inArray } from 'drizzle-orm';
import { memberRoles, realmMembers, realms, users } from '../schema/index.js';
import { findAdminRoles, type AdminRole } from './admins.js';
import type { Database } from './audit.js';
import { labelsOf, loadRoleTrees, type RoleLabel } from './role-tree.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What somebody may do in one organization, from their roles there (ADR-0026). */
export interface MemberAccess {
	readonly permissions: readonly RolePermission[];
	readonly roles: readonly RoleLabel[];
}

export interface AdminAccess {
	/** As an operator: these count for every realm. */
	readonly roles: readonly AdminRole[];
	/** False while the account may have been opened with somebody else's address. */
	readonly emailVerified: boolean;
	/** As a member of the realm that was asked about, with or without a role. */
	readonly member?: Pick<MemberAccess, 'permissions'>;
}

/** Of the organizations among these where the person is a member. */
export async function findMemberships(
	db: Database,
	userId: string,
	realmIds: readonly string[],
): Promise<ReadonlyMap<string, MemberAccess>> {
	if (realmIds.length === 0) return new Map();
	const rows = await db
		.select({ realmId: realmMembers.realmId, roleId: memberRoles.roleId })
		.from(realmMembers)
		.leftJoin(
			memberRoles,
			and(
				eq(memberRoles.realmId, realmMembers.realmId),
				eq(memberRoles.userId, realmMembers.userId),
			),
		)
		.where(and(eq(realmMembers.userId, userId), inArray(realmMembers.realmId, [...realmIds])));
	const held = new Map<string, string[]>();
	for (const { realmId, roleId } of rows)
		held.set(realmId, [...(held.get(realmId) ?? []), ...(roleId === null ? [] : [roleId])]);
	const trees = await loadRoleTrees(db, [...held.keys()]);
	return new Map(
		[...trees].map(([realmId, tree]) => {
			const roleIds = held.get(realmId) ?? [];
			return [
				realmId,
				{
					permissions: [...standingWith(tree, roleIds).permissions],
					roles: labelsOf(tree, roleIds),
				},
			];
		}),
	);
}

/**
 * What an active user of the `system` realm may do, in the realm `slug` if there is one. Undefined for
 * anybody else, so an account that was disabled a moment ago can do nothing at all.
 */
export async function findAccess(
	db: Database,
	userId: string,
	slug?: string,
): Promise<AdminAccess | undefined> {
	if (!UUID.test(userId)) return undefined;
	const [person] = await db
		.select({ emailVerifiedAt: users.emailVerifiedAt })
		.from(users)
		.innerJoin(realms, eq(realms.id, users.realmId))
		.where(and(eq(realms.slug, 'system'), eq(users.id, userId), eq(users.status, 'active')));
	if (person === undefined) return undefined;
	const access = {
		roles: await findAdminRoles(db, userId),
		emailVerified: person.emailVerifiedAt !== null,
	};
	if (slug === undefined) return access;
	const [realm] = await db.select({ id: realms.id }).from(realms).where(eq(realms.slug, slug));
	if (realm === undefined) return access;
	const member = (await findMemberships(db, userId, [realm.id])).get(realm.id);
	return member === undefined ? access : { ...access, member };
}
