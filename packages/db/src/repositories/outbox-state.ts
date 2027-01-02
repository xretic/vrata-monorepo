// SPDX-License-Identifier: Apache-2.0
// What waits in the outbox, for metrics and the operator (ADR-0017). After its last attempt an event
// is dead: the relay leaves it alone until somebody fixed the cause and starts it again here.

import { and, gte, isNull, sql } from 'drizzle-orm';
import { domainEvents } from '../schema/index.js';
import type { Database } from './audit.js';
import { RELAY_DEFAULTS } from './outbox.js';

export interface OutboxBacklog {
	readonly type: string;
	/** Not delivered yet, and still tried. */
	readonly waiting: number;
	readonly dead: number;
	/** Seconds since the oldest event that is still tried; 0 when there is none. */
	readonly oldestWaitingSeconds: number;
}

const isDead = gte(domainEvents.attempts, RELAY_DEFAULTS.maxAttempts);

/** One entry per event type that has undelivered events. */
export async function outboxBacklog(db: Database): Promise<readonly OutboxBacklog[]> {
	return db
		.select({
			type: domainEvents.type,
			waiting: sql<number>`(count(*) filter (where not ${isDead}))::int`,
			dead: sql<number>`(count(*) filter (where ${isDead}))::int`,
			oldestWaitingSeconds: sql<number>`coalesce(floor(extract(epoch from
        clock_timestamp() - min(${domainEvents.occurredAt}) filter (where not ${isDead}))), 0)::int`,
		})
		.from(domainEvents)
		.where(isNull(domainEvents.dispatchedAt))
		.groupBy(domainEvents.type)
		.orderBy(domainEvents.type);
}

/** Deletes the dead events, for when trying again makes no sense: an address that no mail server takes. Returns how many. */
export async function discardDeadEvents(db: Database): Promise<number> {
	const gone = await db
		.delete(domainEvents)
		.where(and(isNull(domainEvents.dispatchedAt), isDead))
		.returning({ id: domainEvents.id });
	return gone.length;
}

/** Gives every dead event all its attempts again, beginning now. Returns how many. */
export async function retryDeadEvents(db: Database): Promise<number> {
	const started = await db
		.update(domainEvents)
		.set({ attempts: 0, nextAttemptAt: null })
		.where(and(isNull(domainEvents.dispatchedAt), isDead))
		.returning({ id: domainEvents.id });
	return started.length;
}
