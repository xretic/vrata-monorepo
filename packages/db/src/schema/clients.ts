// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { boolean, check, index, jsonb, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { avatar, avatarCheck, bytea, createdAt, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/** OIDC clients. `metadata` is validated by `oidc-provider` when loaded. */
export const oidcClients = vrata.table(
	'oidc_clients',
	{
		/** The `client_id`. */
		id: text('id').primaryKey(),
		realmId: uuid('realm_id')
			.notNull()
			.references(() => realms.id, { onDelete: 'restrict' }),
		metadata: jsonb('metadata').notNull(),
		/** Envelope-encrypted client secret. */
		secretEnc: bytea('secret_enc'),
		/** The console skips the consent screen; means nothing for the application of a site (ADR-0023). */
		firstParty: boolean('first_party').notNull().default(false),
		/** Not used since ADR-0023: every application of an organization may call the API. To be dropped. */
		headless: boolean('headless').notNull().default(false),
		/** Pages of the site for the links in e-mails (SEC-API-06); null only for the console. */
		verifyEmailUri: text('verify_email_uri'),
		resetPasswordUri: text('reset_password_uri'),
		avatar: avatar(),
		createdAt: createdAt(),
		updatedAt: timestamptz('updated_at').notNull().defaultNow(),
	},
	(table) => [
		index('oidc_clients_realm_idx').on(table.realmId),
		avatarCheck('oidc_clients_avatar_valid'),
		check('oidc_clients_headless_confidential', sql`not headless or secret_enc is not null`),
		// admin-api checks more; this keeps a token away from http and from a fragment of somebody else.
		check(
			'oidc_clients_verify_email_uri_https',
			sql`verify_email_uri ~ '^https://[^/?#@[:space:]]+([/?][^#[:space:]]*)?$'`,
		),
		check(
			'oidc_clients_reset_password_uri_https',
			sql`reset_password_uri ~ '^https://[^/?#@[:space:]]+([/?][^#[:space:]]*)?$'`,
		),
	],
);

/** Per-realm signing keys; rotation in docs/security/cryptography.md. */
export const signingKeys = vrata.table(
	'signing_keys',
	{
		kid: text('kid').primaryKey(),
		realmId: uuid('realm_id')
			.notNull()
			.references(() => realms.id, { onDelete: 'restrict' }),
		alg: text('alg').notNull(),
		/** Envelope-encrypted private JWK (SEC-DATA-01). */
		privateJwkEnc: bytea('private_jwk_enc').notNull(),
		publicJwk: jsonb('public_jwk').notNull(),
		state: text('state').notNull().default('next'),
		createdAt: createdAt(),
		activatedAt: timestamptz('activated_at'),
		retiredAt: timestamptz('retired_at'),
	},
	(table) => [
		check('signing_keys_alg_valid', sql`alg in ('RS256', 'ES256')`),
		check('signing_keys_state_valid', sql`state in ('next', 'active', 'retired')`),
		// At most one active key per realm and algorithm.
		uniqueIndex('signing_keys_one_active')
			.on(table.realmId, table.alg)
			.where(sql`state = 'active'`),
		// At most one next key per realm and algorithm: concurrent idp instances cannot both add one.
		uniqueIndex('signing_keys_one_next')
			.on(table.realmId, table.alg)
			.where(sql`state = 'next'`),
	],
);
