// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, citext, createdAt, id, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

export const users = vrata.table(
  'users',
  {
    id: id(),
    realmId: uuid('realm_id')
      .notNull()
      .references(() => realms.id, { onDelete: 'restrict' }),
    email: citext('email').notNull(),
    emailVerifiedAt: timestamptz('email_verified_at'),
    displayName: text('display_name'),
    status: text('status').notNull().default('active'),
    createdAt: createdAt(),
    lastLoginAt: timestamptz('last_login_at'),
    /**
     * Sign-ins up to this moment no longer count (SEC-AUTH-07). Deleting `oidc_payloads` rows is
     * not enough: a request in flight writes its session back, and a login that was started but
     * not finished has no row that names the user.
     */
    sessionsRevokedAt: timestamptz('sessions_revoked_at'),
  },
  (table) => [
    // citext compares case-insensitively, so this is uniqueness on (realm_id, lower(email)).
    uniqueIndex('users_realm_email_key').on(table.realmId, table.email),
    // Target of composite foreign keys that keep related rows inside one realm.
    unique('users_realm_id_id_key').on(table.realmId, table.id),
    check('users_status_valid', sql`status in ('active', 'disabled')`),
  ],
);

/** At most one password per user; the PHC string records algorithm and parameters. */
export const passwordCredentials = vrata.table(
  'password_credentials',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    hash: text('hash').notNull(),
    mustChange: boolean('must_change').notNull().default(false),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  () => [check('password_credentials_hash_phc', sql`hash like '$argon2id$%'`)],
);

export const totpCredentials = vrata.table(
  'totp_credentials',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Envelope-encrypted seed (SEC-DATA-01). */
    secretEnc: bytea('secret_enc').notNull(),
    /** Last accepted 30-second step: a code for this step or earlier is a replay (SEC-AUTH-08). */
    lastUsedStep: bigint('last_used_step', { mode: 'bigint' }),
    label: text('label'),
    createdAt: createdAt(),
    lastUsedAt: timestamptz('last_used_at'),
    /** Null while enrollment waits for the first valid code; only confirmed factors count. */
    confirmedAt: timestamptz('confirmed_at'),
  },
  (table) => [index('totp_credentials_user_idx').on(table.userId)],
);

/**
 * Failed second-factor attempts per user in the current window (docs/architecture/mfa.md: 5 per
 * 15 minutes, counted per user, not per IP). One row per user, reset when a window ends.
 */
export const mfaFailures = vrata.table(
  'mfa_failures',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    windowStartedAt: timestamptz('window_started_at').notNull(),
    failures: integer('failures').notNull().default(0),
  },
  () => [check('mfa_failures_non_negative', sql`failures >= 0`)],
);

/** One-time e-mail tokens (SEC-AUTH-06): only the SHA-256 of the token is stored. */
export const emailTokens = vrata.table(
  'email_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').notNull(),
    tokenHash: bytea('token_hash').notNull().unique(),
    createdAt: createdAt(),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (table) => [
    index('email_tokens_user_purpose_idx').on(table.userId, table.purpose),
    index('email_tokens_expires_idx').on(table.expiresAt),
    check('email_tokens_purpose_valid', sql`purpose in ('verify_email', 'reset_password')`),
    check('email_tokens_hash_length', sql`octet_length(token_hash) = 32`),
  ],
);
