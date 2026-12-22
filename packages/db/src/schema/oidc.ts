// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { index, jsonb, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/**
 * Generic `oidc-provider` adapter storage (sessions, grants, codes, tokens). IDs are chosen by
 * `oidc-provider`. Rows carry `realm_id` and every lookup is scoped by it, so an opaque token
 * issued in one realm is never found by another realm's provider.
 */
export const oidcPayloads = vrata.table(
  'oidc_payloads',
  {
    realmId: uuid('realm_id')
      .notNull()
      .references(() => realms.id, { onDelete: 'cascade' }),
    /** Model name: `Session`, `Grant`, `AuthorizationCode`, `RefreshToken`, … */
    type: text('type').notNull(),
    id: text('id').notNull(),
    payload: jsonb('payload').notNull(),
    grantId: text('grant_id'),
    uid: text('uid'),
    userCode: text('user_code'),
    expiresAt: timestamptz('expires_at').notNull(),
    consumedAt: timestamptz('consumed_at'),
  },
  (table) => [
    primaryKey({ name: 'oidc_payloads_pkey', columns: [table.realmId, table.type, table.id] }),
    index('oidc_payloads_grant_idx').on(table.realmId, table.type, table.grantId),
    index('oidc_payloads_uid_idx').on(table.realmId, table.type, table.uid),
    index('oidc_payloads_user_code_idx').on(table.realmId, table.type, table.userCode),
    index('oidc_payloads_expires_idx').on(table.expiresAt),
    // Password reset, disabling a user and "sign out everywhere" delete by account.
    index('oidc_payloads_account_idx').on(table.realmId, sql`(payload->>'accountId')`),
  ],
);
