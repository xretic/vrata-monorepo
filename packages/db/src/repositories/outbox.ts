// SPDX-License-Identifier: Apache-2.0
// Transactional outbox (B1.25, ADR-0017). `withEvents` writes the business rows, the audit
// event and the domain events in one transaction; `relayOnce` hands undispatched events to the
// subscribers (at least once) and marks them dispatched.

import { parseDomainEvent, type DomainEventInput } from '@vrata/contracts/events';
import type { DispatchedEvent, EventSubscriber } from '@vrata/extensions';
import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { domainEvents } from '../schema/index.js';
import { appendAuditEvent, type AuditEventInput, type Database } from './audit.js';

/** What a command returns from inside its transaction. */
export interface Change<T> {
  readonly result: T;
  /** Exactly one audit event per command; its realm is also the events' realm. */
  readonly audit: AuditEventInput;
  readonly events: readonly DomainEventInput[];
  /** W3C `traceparent` of the request, if any. */
  readonly traceContext?: string;
}

export class InvalidDomainEventError extends Error {
  constructor(
    readonly eventType: string,
    readonly reason: 'unknown_type' | 'invalid_payload',
  ) {
    super(`domain event ${eventType}: ${reason}`);
    this.name = 'InvalidDomainEventError';
  }
}

/**
 * Runs `work` in a transaction and records its audit event and domain events in the same
 * transaction: they commit together or not at all. An event that does not match the catalog
 * (for example one carrying an extra field such as a raw token) aborts the transaction.
 */
export async function withEvents<T>(
  db: Database,
  work: (tx: Database) => Promise<Change<T>>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const change = await work(tx);
    await appendAuditEvent(tx, change.audit);
    for (const event of change.events) {
      const parsed = parseDomainEvent(event.type, event.payload);
      if (!parsed.ok) throw new InvalidDomainEventError(event.type, parsed.reason);
      await tx.insert(domainEvents).values({
        realmId: change.audit.realmId,
        type: parsed.event.type,
        version: parsed.version,
        payload: parsed.event.payload,
        traceContext: change.traceContext ?? null,
      });
    }
    return change.result;
  });
}

export interface RelayOptions {
  readonly batchSize?: number;
  /** After this many failed attempts an event is left alone (dead) for an operator to inspect. */
  readonly maxAttempts?: number;
  /** Wait after the first failure; doubles with every further one. */
  readonly retryBaseMs?: number;
  /** Aborting (shutdown) ends the batch after the current event and commits what was delivered. */
  readonly signal?: AbortSignal;
}

export interface RelayResult {
  readonly dispatched: number;
  readonly failed: number;
  /** Of `failed`: events that used up their last attempt and now wait for an operator. */
  readonly dead: number;
}

/** Ten attempts spread over about four hours, so a mail server outage does not lose events. */
export const RELAY_DEFAULTS = Object.freeze({
  batchSize: 100,
  maxAttempts: 10,
  retryBaseMs: 30_000,
});

/**
 * One relay pass: locks a batch of undispatched events (`FOR UPDATE SKIP LOCKED`, so several
 * workers never take the same rows), delivers each to the subscribers that handle its type and
 * marks it dispatched, or counts a failed attempt and postpones the next one. Everything happens
 * in one transaction: if the process dies mid-batch, nothing is marked and the whole batch is
 * delivered again, so delivery is at least once and subscribers must be idempotent by `event.id`.
 */
export async function relayOnce(
  db: Database,
  subscribers: readonly EventSubscriber[],
  options: RelayOptions = {},
): Promise<RelayResult> {
  const batchSize = options.batchSize ?? RELAY_DEFAULTS.batchSize;
  const maxAttempts = options.maxAttempts ?? RELAY_DEFAULTS.maxAttempts;
  const retryBaseSeconds = (options.retryBaseMs ?? RELAY_DEFAULTS.retryBaseMs) / 1000;
  return db.transaction(async (tx) => {
    const batch = await tx
      .select()
      .from(domainEvents)
      .where(
        and(
          isNull(domainEvents.dispatchedAt),
          lt(domainEvents.attempts, maxAttempts),
          or(isNull(domainEvents.nextAttemptAt), sql`${domainEvents.nextAttemptAt} <= now()`),
        ),
      )
      .orderBy(asc(domainEvents.occurredAt), asc(domainEvents.id))
      .limit(batchSize)
      .for('update', { skipLocked: true });
    let dispatched = 0;
    let failed = 0;
    let dead = 0;
    for (const row of batch) {
      if (options.signal?.aborted === true) break;
      const parsed = parseDomainEvent(row.type, row.payload);
      const event: DispatchedEvent = {
        id: row.id,
        realmId: row.realmId,
        type: row.type,
        version: row.version,
        occurredAt: row.occurredAt,
        payload: parsed.ok ? parsed.event.payload : row.payload,
      };
      const delivered = parsed.ok && (await deliver(event, subscribers));
      if (delivered) {
        await tx
          .update(domainEvents)
          .set({ dispatchedAt: sql`now()` })
          .where(eq(domainEvents.id, row.id));
        dispatched += 1;
      } else {
        await tx
          .update(domainEvents)
          .set({
            attempts: sql`${domainEvents.attempts} + 1`,
            nextAttemptAt: sql`clock_timestamp() + make_interval(secs => ${retryBaseSeconds}::double precision * power(2, ${domainEvents.attempts}))`,
          })
          .where(eq(domainEvents.id, row.id));
        failed += 1;
        if (row.attempts + 1 >= maxAttempts) dead += 1;
      }
    }
    return { dispatched, failed, dead };
  });
}

/** True when every interested subscriber handled the event. */
async function deliver(
  event: DispatchedEvent,
  subscribers: readonly EventSubscriber[],
): Promise<boolean> {
  for (const subscriber of subscribers) {
    if (!subscriber.handles.includes(event.type)) continue;
    try {
      await subscriber.handle(event);
    } catch {
      // The subscriber logs its own failure.
      return false;
    }
  }
  return true;
}
