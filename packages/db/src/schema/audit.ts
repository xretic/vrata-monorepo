// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { bigint, check, index, inet, jsonb, text, unique, uuid } from 'drizzle-orm/pg-core';
import { bytea, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/**
 * Append-only, hash-chained per realm (SEC-DATA-02, SEC-DATA-05). Applications may insert but
 * never update or delete (grants; UPDATE and TRUNCATE are also refused by triggers).
 *
 * The chain is computed by the database, not by the caller: a BEFORE INSERT trigger
 * (migration 0001) takes a per-realm advisory lock, sets `chain_seq` and `prev_hash` from the
 * realm's last event and `hash = SHA-256(prev_hash || vrata.audit_canonical(row))`. Whatever
 * the caller supplies for those three columns is overwritten.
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
		/** Position in the realm's chain, from 1. Set by the trigger. */
		chainSeq: bigint('chain_seq', { mode: 'bigint' })
			.notNull()
			.$defaultFn(() => 0n),
		/** Null only for the first event of a realm. Set by the trigger. */
		prevHash: bytea('prev_hash'),
		/** Set by the trigger; the placeholder only satisfies the insert type. */
		hash: bytea('hash')
			.notNull()
			.$defaultFn(() => new Uint8Array(32)),
	},
	(table) => [
		index('audit_events_realm_idx').on(table.realmId, table.id),
		unique('audit_events_realm_chain_key').on(table.realmId, table.chainSeq),
		// The log is never purged, so every filter of admin-api needs one.
		index('audit_events_action_idx').on(table.realmId, table.action, table.id),
		index('audit_events_actor_idx').on(table.realmId, table.actorId, table.id),
		index('audit_events_target_idx').on(table.realmId, table.targetType, table.targetId),
		check(
			'audit_events_actor_type_valid',
			sql`actor_type in ('user', 'admin', 'client', 'system')`,
		),
		check('audit_events_outcome_valid', sql`outcome in ('success', 'failure')`),
		check('audit_events_hash_length', sql`octet_length(hash) = 32`),
		check(
			'audit_events_prev_hash_length',
			sql`prev_hash is null or octet_length(prev_hash) = 32`,
		),
	],
);
