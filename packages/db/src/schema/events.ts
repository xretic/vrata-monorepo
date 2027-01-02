// SPDX-License-Identifier: Apache-2.0
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, uuid } from 'drizzle-orm/pg-core';
import { id, timestamptz, vrata } from './common.js';
import { realms } from './realms.js';

/**
 * Transactional outbox (ADR-0017): written in the same transaction as the change and its audit
 * event, dispatched by the worker's relay. Payloads hold IDs and non-sensitive attributes only,
 * validated against the catalog in `@vrata/contracts/events` (SEC-DATA-03).
 */
export const domainEvents = vrata.table(
	'domain_events',
	{
		/** UUIDv7: ordering, and the idempotency key for subscribers. */
		id: id(),
		realmId: uuid('realm_id')
			.notNull()
			.references(() => realms.id, { onDelete: 'restrict' }),
		type: text('type').notNull(),
		version: integer('version').notNull(),
		occurredAt: timestamptz('occurred_at').notNull().defaultNow(),
		payload: jsonb('payload').notNull(),
		/** W3C `traceparent` of the request that caused the event. */
		traceContext: text('trace_context'),
		dispatchedAt: timestamptz('dispatched_at'),
		attempts: integer('attempts').notNull().default(0),
		/** After a failed attempt: not delivered again before this time (backoff). */
		nextAttemptAt: timestamptz('next_attempt_at'),
	},
	(table) => [
		// The relay reads only undispatched rows, oldest first.
		index('domain_events_undispatched_idx')
			.on(table.occurredAt, table.id)
			.where(sql`dispatched_at is null`),
		// The purge looks for the old ones of these.
		index('domain_events_dispatched_idx')
			.on(table.dispatchedAt)
			.where(sql`dispatched_at is not null`),
		index('domain_events_realm_idx').on(table.realmId, table.occurredAt),
		check('domain_events_type_format', sql`type ~ '^[a-z]+\\.[a-z_]+$'`),
		check('domain_events_version_positive', sql`version > 0`),
		check('domain_events_attempts_non_negative', sql`attempts >= 0`),
	],
);
