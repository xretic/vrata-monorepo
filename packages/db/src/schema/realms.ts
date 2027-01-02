// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { check, index, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { avatar, avatarCheck, createdAt, id, timestamptz, vrata } from './common.js';

/** Tenants (ADR-0010). `settings` is validated by a Zod schema in `contracts`. */
export const realms = vrata.table(
	'realms',
	{
		id: id(),
		slug: text('slug').notNull().unique(),
		displayName: text('display_name').notNull(),
		avatar: avatar(),
		settings: jsonb('settings').notNull().default({}),
		branding: jsonb('branding').notNull().default({}),
		/**
		 * Who created it for themselves (ADR-0024). Null for one that an operator made: those have no limits. No
		 * foreign key: the mark has to outlast the account and the membership.
		 */
		createdBy: uuid('created_by'),
		createdAt: createdAt(),
		updatedAt: timestamptz('updated_at').notNull().defaultNow(),
	},
	(table) => [
		avatarCheck('realms_avatar_valid'),
		check('realms_slug_format', sql`slug ~ '^[a-z0-9-]{2,32}$'`),
		index('realms_created_by_idx')
			.on(table.createdBy)
			.where(sql`created_by is not null`),
	],
);
