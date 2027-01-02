// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	foreignKey,
	index,
	integer,
	text,
	unique,
	uniqueIndex,
	uuid,
	type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { avatar, avatarCheck, bytea, citext, createdAt, id, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/**
 * What belongs to a user carries the user's realm, and the key goes to both columns: the database
 * itself refuses a password, a factor or a link of a user under another realm (ADR-0010).
 */
const userKey = (
	name: string,
	table: { readonly realmId: AnyPgColumn; readonly userId: AnyPgColumn },
) =>
	foreignKey({
		name,
		columns: [table.realmId, table.userId],
		foreignColumns: [users.realmId, users.id],
	}).onDelete('cascade');

export const users = vrata.table(
	'users',
	{
		id: id(),
		realmId: uuid('realm_id')
			.notNull()
			.references(() => realms.id, { onDelete: 'restrict' }),
		email: citext('email').notNull(),
		emailVerifiedAt: timestamptz('email_verified_at'),
		/** An administrator said that the address is right; its owner never showed it. Counts for limits of mails. */
		emailVouched: boolean('email_vouched').notNull().default(false),
		displayName: text('display_name'),
		avatar: avatar(),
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
		index('users_email_prefix_idx').on(table.realmId, sql`lower(email::text) text_pattern_ops`),
		index('users_avatar_idx')
			.on(table.realmId, table.avatar)
			.where(sql`avatar is not null`),
		avatarCheck('users_avatar_valid'),
		check('users_status_valid', sql`status in ('active', 'disabled')`),
	],
);

/** At most one password per user; the PHC string records algorithm and parameters. */
export const passwordCredentials = vrata.table(
	'password_credentials',
	{
		userId: uuid('user_id').primaryKey(),
		realmId: uuid('realm_id').notNull(),
		hash: text('hash').notNull(),
		mustChange: boolean('must_change').notNull().default(false),
		updatedAt: timestamptz('updated_at').notNull().defaultNow(),
	},
	(table) => [
		userKey('password_credentials_user_fk', table),
		check('password_credentials_hash_phc', sql`hash like '$argon2id$%'`),
	],
);

export const totpCredentials = vrata.table(
	'totp_credentials',
	{
		id: id(),
		userId: uuid('user_id').notNull(),
		realmId: uuid('realm_id').notNull(),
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
	(table) => [
		userKey('totp_credentials_user_fk', table),
		index('totp_credentials_user_idx').on(table.userId),
	],
);

/**
 * Failed second-factor attempts per user in the current window (docs/architecture/mfa.md: 5 per
 * 15 minutes, counted per user, not per IP). One row per user, reset when a window ends.
 */
export const mfaFailures = vrata.table(
	'mfa_failures',
	{
		userId: uuid('user_id').primaryKey(),
		realmId: uuid('realm_id').notNull(),
		windowStartedAt: timestamptz('window_started_at').notNull(),
		failures: integer('failures').notNull().default(0),
	},
	(table) => [
		userKey('mfa_failures_user_fk', table),
		check('mfa_failures_non_negative', sql`failures >= 0`),
	],
);

/** One-time e-mail tokens (SEC-AUTH-06): only the SHA-256 of the token is stored. */
export const emailTokens = vrata.table(
	'email_tokens',
	{
		id: id(),
		userId: uuid('user_id').notNull(),
		realmId: uuid('realm_id').notNull(),
		purpose: text('purpose').notNull(),
		tokenHash: bytea('token_hash').notNull().unique(),
		/** SHA-256 of the address that the mail went to. Null for the link of `vrata admin bootstrap`, which is printed. */
		addressHash: bytea('address_hash'),
		createdAt: createdAt(),
		expiresAt: timestamptz('expires_at').notNull(),
		usedAt: timestamptz('used_at'),
	},
	(table) => [
		userKey('email_tokens_user_fk', table),
		index('email_tokens_user_purpose_idx').on(table.userId, table.purpose),
		index('email_tokens_expires_idx').on(table.expiresAt),
		check('email_tokens_purpose_valid', sql`purpose in ('verify_email', 'reset_password')`),
		check('email_tokens_hash_length', sql`octet_length(token_hash) = 32`),
		check('email_tokens_address_length', sql`octet_length(address_hash) = 32`),
	],
);
