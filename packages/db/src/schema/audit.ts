// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { bigint, check, index, inet, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/**
 * Append-only, hash-chained per realm (SEC-DATA-02, SEC-DATA-05). Applications may insert but
 * never update or delete (enforced by grants). `hash = SHA-256(prev_hash || canonical row)`;
 * the writer and the verifier are B1.4.
 */
export const auditEvents = vrata.table(
  'audit_events',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
    realmId: uuid('realm_id')
      .notNull()
      .references(() => realms.id, { onDelete: 'restrict' }),
    occurredAt: timestamptz('occurred_at').notNull().defaultNow(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id'),
    outcome: text('outcome').notNull(),
    details: jsonb('details').notNull().default({}),
    /** Null only for the first event of a realm. */
    prevHash: bytea('prev_hash'),
    hash: bytea('hash').notNull(),
  },
  (table) => [
    index('audit_events_realm_idx').on(table.realmId, table.id),
    index('audit_events_target_idx').on(table.realmId, table.targetType, table.targetId),
    check(
      'audit_events_actor_type_valid',
      sql`actor_type in ('user', 'admin', 'client', 'system')`,
    ),
    check('audit_events_outcome_valid', sql`outcome in ('success', 'failure')`),
    check('audit_events_hash_length', sql`octet_length(hash) = 32`),
    check('audit_events_prev_hash_length', sql`prev_hash is null or octet_length(prev_hash) = 32`),
  ],
);
