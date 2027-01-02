// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	foreignKey,
	index,
	integer,
	primaryKey,
	text,
	unique,
	uniqueIndex,
	uuid,
} from 'drizzle-orm/pg-core';
import { id, vrata } from './common.js';
import { realms } from './realms.js';
import { users } from './users.js';

/**
 * In `system`: the roles of operators, by name (ADR-0024). In an organization: its own roles and groups of roles, one
 * tree (ADR-0026, `roleTree` of @vrata/domain). A trigger (0022) gives every new organization its first three.
 */
export const roles = vrata.table(
	'roles',
	{
		id: id(),
		realmId: uuid('realm_id')
			.notNull()
			.references(() => realms.id, { onDelete: 'restrict' }),
		name: text('name').notNull(),
		kind: text('kind').notNull().default('role'),
		/** The role or group that it is inside of. */
		parentId: uuid('parent_id'),
		/** Among those inside the same one, from the top. */
		position: integer('position').notNull().default(0),
		color: text('color'),
		permissions: text('permissions').array().notNull().default([]),
		/** The one that stands above all others and cannot be changed or deleted. */
		isOwner: boolean('is_owner').notNull().default(false),
	},
	(table) => [
		foreignKey({
			name: 'roles_parent_fk',
			columns: [table.realmId, table.parentId],
			foreignColumns: [table.realmId, table.id],
		}),
		uniqueIndex('roles_one_owner_key')
			.on(table.realmId)
			.where(sql`is_owner`),
		check('roles_kind_valid', sql`kind in ('role', 'group')`),
		check('roles_color_valid', sql`color ~ '^#[0-9a-f]{6}$'`),
		check(
			'roles_permissions_valid',
			sql`permissions <@ array['view_users', 'view_audit', 'manage_applications', 'manage_users', 'manage_credentials', 'manage_members', 'manage_roles', 'manage_organization']`,
		),
		check('roles_group_empty', sql`kind = 'role' or (permissions = '{}' and not is_owner)`),
		unique('roles_realm_name_key').on(table.realmId, table.name),
		unique('roles_realm_id_id_key').on(table.realmId, table.id),
	],
);

/**
 * Role assignments. `realm_id` plus composite foreign keys make it impossible to give a user a
 * role from another realm (for example a `system` admin role to a `default` realm user).
 */
export const userRoles = vrata.table(
	'user_roles',
	{
		realmId: uuid('realm_id').notNull(),
		userId: uuid('user_id').notNull(),
		roleId: uuid('role_id').notNull(),
	},
	(table) => [
		primaryKey({ name: 'user_roles_pkey', columns: [table.userId, table.roleId] }),
		foreignKey({
			name: 'user_roles_user_fk',
			columns: [table.realmId, table.userId],
			foreignColumns: [users.realmId, users.id],
		}).onDelete('cascade'),
		foreignKey({
			name: 'user_roles_role_fk',
			columns: [table.realmId, table.roleId],
			foreignColumns: [roles.realmId, roles.id],
		}).onDelete('cascade'),
		index('user_roles_role_idx').on(table.roleId),
	],
);
