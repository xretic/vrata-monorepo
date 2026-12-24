// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { check, jsonb, text } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz, vrata } from './common.js';

/** Tenants (ADR-0010). `settings` is validated by a Zod schema in `contracts`. */
export const realms = vrata.table(
  'realms',
  {
    id: id(),
    slug: text('slug').notNull().unique(),
    displayName: text('display_name').notNull(),
    settings: jsonb('settings').notNull().default({}),
    branding: jsonb('branding').notNull().default({}),
    createdAt: createdAt(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  () => [check('realms_slug_format', sql`slug ~ '^[a-z0-9-]{2,32}$'`)],
);
