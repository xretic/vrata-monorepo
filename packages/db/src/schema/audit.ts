// SPDX-License-Identifier: Apache-2.0
// The audit log: append-only and hash-chained per realm (SEC-DATA-05; written in B1.4).

import { sql } from 'drizzle-orm';
import { bigint, check, index, inet, jsonb, text, unique, uuid } from 'drizzle-orm/pg-core';
import { at, bytea, vrata } from './columns.js';
import { realms } from './identity.js';

export const auditEvents = vrata.table(
  'audit_events',
  {
    id: bigint({ mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
    realm_id: uuid()
      .notNull()
      .references(() => realms.id),
    occurred_at: at().notNull().defaultNow(),
    actor_type: text().notNull(),
    actor_id: text(),
    action: text().notNull(),
    target_type: text(),
    target_id: text(),
    ip: inet(),
    user_agent: text(),
    request_id: text(),
    outcome: text().notNull(),
    details: jsonb().notNull().default({}),
    /** Null only for the first event of a realm. */
    prev_hash: bytea(),
    hash: bytea().notNull(),
  },
  (t) => [
    check('audit_events_outcome_known', sql`${t.outcome} IN ('success', 'failure')`),
    check(
      'audit_events_hashes_are_sha256',
      sql`octet_length(${t.hash}) = 32 AND octet_length(${t.prev_hash}) = 32`,
    ),
    // Each event has one successor, and each realm one first event: the chain cannot fork.
    unique('audit_events_chain_key').on(t.realm_id, t.prev_hash).nullsNotDistinct(),
    index('audit_events_realm_occurred_at_idx').on(t.realm_id, t.occurred_at),
  ],
);
