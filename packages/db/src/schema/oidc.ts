// SPDX-License-Identifier: Apache-2.0
import { index, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/**
 * Generic `oidc-provider` adapter storage (sessions, grants, codes, tokens). What oidc-provider uses
 * as an ID is the token itself, so `id`, `grant_id`, `uid` and `user_code` hold its SHA-256
 * (base64url), and the payload, which repeats it, is encrypted: a copy of this table signs nobody
 * in (threat A17). Rows carry `realm_id` and every lookup is scoped by it, so an opaque token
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
    /** Envelope-encrypted JSON (SEC-DATA-01). */
    payloadEnc: bytea('payload_enc').notNull(),
    /** The user, for signing out everywhere. */
    accountId: text('account_id'),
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
    index('oidc_payloads_account_idx').on(table.realmId, table.accountId),
  ],
);
