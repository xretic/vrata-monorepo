// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import {
	check,
	foreignKey,
	index,
	primaryKey,
	text,
	uniqueIndex,
	uuid,
	type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { citext, createdAt, id, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';
import { roles } from './roles.js';
import { users } from './users.js';

const roleCheck = (name: string) => check(name, sql`role in ('owner', 'admin', 'viewer')`);
const realmId = () =>
	uuid('realm_id')
		.notNull()
		.references((): AnyPgColumn => realms.id, { onDelete: 'restrict' });

/**
 * Who works in an organization (ADR-0024). The user belongs to the `system` realm and the organization is any
 * other one: a trigger (0017) refuses the rest, so the user of a site can never become its administrator.
 */
export const realmMembers = vrata.table(
	'realm_members',
	{
		realmId: realmId(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		/** Not read since ADR-0026, which has `member_roles`. Still written, for the previous version of admin-api. */
		role: text('role').notNull(),
		createdAt: createdAt(),
	},
	(table) => [
		primaryKey({ name: 'realm_members_pkey', columns: [table.realmId, table.userId] }),
		index('realm_members_user_idx').on(table.userId),
		roleCheck('realm_members_role_valid'),
	],
);

/** The roles of a member (ADR-0026). Only of the same organization; a trigger (0022) refuses groups. */
export const memberRoles = vrata.table(
	'member_roles',
	{
		realmId: uuid('realm_id').notNull(),
		userId: uuid('user_id').notNull(),
		roleId: uuid('role_id').notNull(),
	},
	(table) => [
		primaryKey({
			name: 'member_roles_pkey',
			columns: [table.realmId, table.userId, table.roleId],
		}),
		foreignKey({
			name: 'member_roles_member_fk',
			columns: [table.realmId, table.userId],
			foreignColumns: [realmMembers.realmId, realmMembers.userId],
		}).onDelete('cascade'),
		foreignKey({
			name: 'member_roles_role_fk',
			columns: [table.realmId, table.roleId],
			foreignColumns: [roles.realmId, roles.id],
		}).onDelete('cascade'),
		index('member_roles_role_idx').on(table.roleId),
	],
);

/** Waits for the person with this verified address. Not a secret: nothing in it lets anybody in. */
export const realmInvitations = vrata.table(
	'realm_invitations',
	{
		id: id(),
		realmId: realmId(),
		email: citext('email').notNull(),
		/** As in `realm_members`. */
		role: text('role').notNull(),
		/** Null once the role is gone: the invitation is then worth nothing. */
		roleId: uuid('role_id').references(() => roles.id, { onDelete: 'set null' }),
		invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
		status: text('status').notNull().default('open'),
		createdAt: createdAt(),
		expiresAt: timestamptz('expires_at').notNull(),
	},
	(table) => [
		uniqueIndex('realm_invitations_open_key')
			.on(table.realmId, table.email)
			.where(sql`status = 'open'`),
		index('realm_invitations_email_idx')
			.on(table.email)
			.where(sql`status = 'open'`),
		index('realm_invitations_realm_idx').on(table.realmId, table.createdAt),
		index('realm_invitations_expires_idx').on(table.expiresAt),
		roleCheck('realm_invitations_role_valid'),
		check(
			'realm_invitations_status_valid',
			sql`status in ('open', 'accepted', 'declined', 'withdrawn')`,
		),
	],
);
