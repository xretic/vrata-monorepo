// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import {
	check,
	index,
	primaryKey,
	text,
	uniqueIndex,
	uuid,
	type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { citext, createdAt, id, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';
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
		role: text('role').notNull(),
		createdAt: createdAt(),
	},
	(table) => [
		primaryKey({ name: 'realm_members_pkey', columns: [table.realmId, table.userId] }),
		index('realm_members_user_idx').on(table.userId),
		roleCheck('realm_members_role_valid'),
	],
);

/** Waits for the person with this verified address. Not a secret: nothing in it lets anybody in. */
export const realmInvitations = vrata.table(
	'realm_invitations',
	{
		id: id(),
		realmId: realmId(),
		email: citext('email').notNull(),
		role: text('role').notNull(),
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
