// SPDX-License-Identifier: Apache-2.0
// Realms, users, their credentials and roles.
//
// Every tenant-owned table carries realm_id (ADR-0010), and children point at
// (realm_id, parent id), so PostgreSQL itself refuses a credential or a role grant that crosses
// realms, whatever the query says.

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, bytea, citext, uuidv7, vrata } from './columns.js';

export const realms = vrata.table(
  'realms',
  {
    id: uuidv7().primaryKey(),
    slug: text().notNull().unique(),
    display_name: text().notNull(),
    /** Validated with the Zod schema in @vrata/contracts on every read and write. */
    settings: jsonb().notNull().default({}),
    branding: jsonb().notNull().default({}),
    created_at: at().notNull().defaultNow(),
    updated_at: at().notNull().defaultNow(),
  },
  (t) => [check('realms_slug_format', sql`${t.slug} ~ '^[a-z0-9-]{2,32}$'`)],
);

export const users = vrata.table(
  'users',
  {
    id: uuidv7().primaryKey(),
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    /** Stored as entered; citext makes the unique constraint case-insensitive. */
    email: citext().notNull(),
    email_verified_at: at(),
    display_name: text(),
    status: text().notNull().default('active'),
    created_at: at().notNull().defaultNow(),
    last_login_at: at(),
  },
  (t) => [
    unique('users_realm_id_id_key').on(t.realm_id, t.id),
    unique('users_realm_id_email_key').on(t.realm_id, t.email),
    check('users_email_length', sql`char_length(${t.email}::text) <= 320`),
    check('users_status_known', sql`${t.status} IN ('active', 'disabled')`),
  ],
);

/** (realm_id, user_id) → users; credentials disappear with their user. */
const userInRealm = { onDelete: 'cascade' } as const;

export const passwordCredentials = vrata.table(
  'password_credentials',
  {
    user_id: uuid().primaryKey(),
    realm_id: uuid().notNull(),
    /** PHC string: algorithm and parameters included, so a login can rehash. */
    hash: text().notNull(),
    must_change: boolean().notNull().default(false),
    updated_at: at().notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'password_credentials_user_fk',
      columns: [t.realm_id, t.user_id],
      foreignColumns: [users.realm_id, users.id],
    }).onDelete(userInRealm.onDelete),
    index('password_credentials_realm_user_idx').on(t.realm_id, t.user_id),
  ],
);

export const totpCredentials = vrata.table(
  'totp_credentials',
  {
    id: uuidv7().primaryKey(),
    realm_id: uuid().notNull(),
    user_id: uuid().notNull(),
    secret_enc: bytea().notNull(),
    /** Null until the user has entered a first code: an unconfirmed secret protects nothing. */
    confirmed_at: at(),
    /** The last accepted time step: a code is never accepted twice. */
    last_used_step: bigint({ mode: 'bigint' }),
    label: text().notNull(),
    created_at: at().notNull().defaultNow(),
    last_used_at: at(),
  },
  (t) => [
    foreignKey({
      name: 'totp_credentials_user_fk',
      columns: [t.realm_id, t.user_id],
      foreignColumns: [users.realm_id, users.id],
    }).onDelete(userInRealm.onDelete),
    index('totp_credentials_realm_user_idx').on(t.realm_id, t.user_id),
  ],
);

export const emailTokens = vrata.table(
  'email_tokens',
  {
    id: uuidv7().primaryKey(),
    realm_id: uuid().notNull(),
    user_id: uuid().notNull(),
    purpose: text().notNull(),
    /**
     * The address the mail goes to. Redeeming compares it with the user's address, so a link
     * for an old address never verifies a new one.
     */
    email: citext().notNull(),
    /** SHA-256 of the token; the token itself exists only in the mail (ADR-0017). */
    token_hash: bytea().notNull().unique(),
    expires_at: at().notNull(),
    used_at: at(),
    created_at: at().notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'email_tokens_user_fk',
      columns: [t.realm_id, t.user_id],
      foreignColumns: [users.realm_id, users.id],
    }).onDelete(userInRealm.onDelete),
    // A 24 h verification link must never pass as a password reset.
    check('email_tokens_purpose_known', sql`${t.purpose} IN ('verify_email', 'reset_password')`),
    check('email_tokens_hash_is_sha256', sql`octet_length(${t.token_hash}) = 32`),
    index('email_tokens_realm_user_idx').on(t.realm_id, t.user_id, t.purpose),
    index('email_tokens_expires_at_idx').on(t.expires_at),
  ],
);

export const roles = vrata.table(
  'roles',
  {
    id: uuidv7().primaryKey(),
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    name: text().notNull(),
  },
  (t) => [
    unique('roles_realm_id_id_key').on(t.realm_id, t.id),
    unique('roles_realm_id_name_key').on(t.realm_id, t.name),
  ],
);

export const userRoles = vrata.table(
  'user_roles',
  {
    realm_id: uuid().notNull(),
    user_id: uuid().notNull(),
    role_id: uuid().notNull(),
    granted_at: at().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'user_roles_pkey', columns: [t.realm_id, t.user_id, t.role_id] }),
    foreignKey({
      name: 'user_roles_user_fk',
      columns: [t.realm_id, t.user_id],
      foreignColumns: [users.realm_id, users.id],
    }).onDelete(userInRealm.onDelete),
    // No cascade: a role that somebody still has cannot be deleted by accident.
    foreignKey({
      name: 'user_roles_role_fk',
      columns: [t.realm_id, t.role_id],
      foreignColumns: [roles.realm_id, roles.id],
    }),
    index('user_roles_role_idx').on(t.realm_id, t.role_id),
  ],
);
