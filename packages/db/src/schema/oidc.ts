// SPDX-License-Identifier: Apache-2.0
// OpenID Connect: clients, signing keys and the storage of oidc-provider.

import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, bytea, uuidv7, vrata } from './columns.js';
import { realms } from './identity.js';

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
  (t) => [unique('oidc_clients_realm_id_client_id_key').on(t.realm_id, t.client_id)],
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
    check('signing_keys_state_known', sql`${t.state} IN ('next', 'active', 'retired')`),
    // One key signs at a time, and one waits: two rotations at once cannot both win.
    uniqueIndex('signing_keys_one_per_state')
      .on(t.realm_id, t.alg, t.state)
      .where(sql`${t.state} <> 'retired'`),
    index('signing_keys_realm_idx').on(t.realm_id),
  ],
);

/**
 * Generic storage of oidc-provider (codes, sessions, grants, tokens). One provider runs per
 * realm (ADR-0010), and the realm is part of the key: no realm can find another one's records.
 */
export const oidcPayloads = vrata.table(
  'oidc_payloads',
  {
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    type: text().notNull(),
    id: text().notNull(),
    payload: jsonb().notNull(),
    grant_id: text(),
    uid: text(),
    user_code: text(),
    expires_at: at(),
    consumed_at: at(),
  },
  (t) => [
    primaryKey({ name: 'oidc_payloads_pkey', columns: [t.realm_id, t.type, t.id] }),
    index('oidc_payloads_grant_idx').on(t.realm_id, t.type, t.grant_id),
    index('oidc_payloads_uid_idx').on(t.realm_id, t.type, t.uid),
    index('oidc_payloads_user_code_idx').on(t.realm_id, t.type, t.user_code),
    index('oidc_payloads_expires_at_idx').on(t.expires_at),
  ],
);
