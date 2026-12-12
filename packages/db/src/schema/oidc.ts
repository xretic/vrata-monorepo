// SPDX-License-Identifier: Apache-2.0
// OpenID Connect: clients, signing keys and the storage of oidc-provider.

import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, bytea, uuidv7, vrata } from './columns.js';
import { realms, users } from './identity.js';

export const oidcClients = vrata.table(
  'oidc_clients',
  {
    /** Also the row ID in the AAD of secret_enc, so it is unique across realms. */
    id: uuidv7().primaryKey(),
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    /** The protocol's `client_id`: free text, because clients migrate from Keycloak with theirs. */
    client_id: text().notNull(),
    /** Validated by oidc-provider when the client is loaded. */
    metadata: jsonb().notNull(),
    /** Null for public clients. */
    secret_enc: bytea(),
    first_party: boolean().notNull().default(false),
    created_at: at().notNull().defaultNow(),
  },
  (t) => [
    unique('oidc_clients_realm_id_client_id_key').on(t.realm_id, t.client_id),
    check('oidc_clients_client_id_length', sql`char_length(${t.client_id}) BETWEEN 1 AND 255`),
    // The provider's metadata format has a client_secret; ours lives in secret_enc only.
    check('oidc_clients_metadata_has_no_secret', sql`NOT ${t.metadata} ? 'client_secret'`),
  ],
);

export const signingKeys = vrata.table(
  'signing_keys',
  {
    kid: uuidv7().primaryKey(),
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    alg: text().notNull(),
    private_jwk_enc: bytea().notNull(),
    public_jwk: jsonb().notNull(),
    state: text().notNull(),
    created_at: at().notNull().defaultNow(),
    activated_at: at(),
    retired_at: at(),
  },
  (t) => [
    check('signing_keys_state_known', sql`${t.state} IN ('next', 'active', 'retired', 'revoked')`),
    check('signing_keys_alg_allowed', sql`${t.alg} IN ('RS256', 'PS256', 'ES256', 'EdDSA')`),
    // public_jwk is published as it is: refuse every private JWK member (RFC 7518 §6).
    check(
      'signing_keys_public_jwk_is_public',
      sql`NOT ${t.public_jwk} ?| ARRAY['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k']`,
    ),
    // One key signs at a time, and one waits: two rotations at once cannot both win.
    uniqueIndex('signing_keys_one_per_state')
      .on(t.realm_id, t.alg, t.state)
      .where(sql`${t.state} IN ('next', 'active')`),
    index('signing_keys_realm_idx').on(t.realm_id),
  ],
);

/**
 * Generic storage of oidc-provider (codes, sessions, grants, tokens). One provider runs per
 * realm (ADR-0010), and the realm is part of the key: no realm can find another one's records.
 *
 * The provider's IDs are the secrets themselves (a refresh token, an authorization code, a
 * session ID), and its payload repeats them. So IDs are stored as SHA-256 and the payload is
 * encrypted: a copy of this table opens no session.
 */
export const oidcPayloads = vrata.table(
  'oidc_payloads',
  {
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    type: text().notNull(),
    id_hash: bytea().notNull(),
    payload_enc: bytea().notNull(),
    /** The account, once known: records disappear with their user and can be revoked by user. */
    user_id: uuid(),
    grant_id_hash: bytea(),
    uid_hash: bytea(),
    user_code_hash: bytea(),
    expires_at: at(),
    consumed_at: at(),
  },
  (t) => [
    primaryKey({ name: 'oidc_payloads_pkey', columns: [t.realm_id, t.type, t.id_hash] }),
    foreignKey({
      name: 'oidc_payloads_user_fk',
      columns: [t.realm_id, t.user_id],
      foreignColumns: [users.realm_id, users.id],
    }).onDelete('cascade'),
    check(
      'oidc_payloads_hashes_are_sha256',
      sql`octet_length(${t.id_hash}) = 32 AND octet_length(${t.grant_id_hash}) = 32
          AND octet_length(${t.uid_hash}) = 32 AND octet_length(${t.user_code_hash}) = 32`,
    ),
    index('oidc_payloads_user_idx').on(t.realm_id, t.user_id),
    index('oidc_payloads_grant_idx').on(t.realm_id, t.grant_id_hash),
    index('oidc_payloads_uid_idx').on(t.realm_id, t.type, t.uid_hash),
    index('oidc_payloads_user_code_idx').on(t.realm_id, t.type, t.user_code_hash),
    index('oidc_payloads_expires_at_idx').on(t.expires_at),
  ],
);
