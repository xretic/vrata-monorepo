// SPDX-License-Identifier: Apache-2.0
// Transactional outbox (B1.25, ADR-0017). `withEvents` writes the business rows, the audit
// event and the domain events in one transaction; `relayOnce` hands undispatched events to the
// subscribers (at least once) and marks them dispatched.

import { parseDomainEvent, type DomainEventInput } from '@vrata/contracts/events';
import type { DispatchedEvent, EventSubscriber } from '@vrata/extensions';
import { and, asc, eq, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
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
  /** Events per pass. */
  readonly batchSize?: number;
  /** After this many failed attempts an event is left alone (dead) for an operator to inspect. */
  readonly maxAttempts?: number;
  /** Wait after the first failure; doubles with every further one. */
  readonly retryBaseMs?: number;
  /** A delivery that takes longer counts as failed. */
  readonly deliveryTimeoutMs?: number;
  /** Aborting (shutdown) ends the pass after the current event. */
  readonly signal?: AbortSignal;
}

export interface RelayResult {
  readonly dispatched: number;
  readonly failed: number;
  /** Of `failed`: events that used up their last attempt and now wait for an operator. */
  readonly dead: number;
}

/**
 * Ten attempts spread over about four hours, so a mail server outage does not lose events. The
 * delivery timeout stays below the worker role's `idle_in_transaction_session_timeout` (60 s):
 * past that PostgreSQL ends the connection and the attempt would never be counted.
 */
export const RELAY_DEFAULTS = Object.freeze({
  batchSize: 100,
  maxAttempts: 10,
  retryBaseMs: 30_000,
  deliveryTimeoutMs: 30_000,
});

interface Outcome {
  readonly id: string;
  readonly state: 'dispatched' | 'failed' | 'dead';
}

/**
 * One relay pass: up to `batchSize` undispatched events, oldest first. Each event has a
 * transaction of its own, which locks it (`FOR UPDATE SKIP LOCKED`, so several workers never take
 * the same one), delivers it to the subscribers that handle its type and marks it dispatched, or
 * counts a failed attempt and postpones the next one. If the process dies, only the event in hand
 * is delivered again; delivery is at least once and subscribers must be idempotent by `event.id`.
 */
export async function relayOnce(
  db: Database,
  subscribers: readonly EventSubscriber[],
  options: RelayOptions = {},
): Promise<RelayResult> {
  const settings = {
    maxAttempts: options.maxAttempts ?? RELAY_DEFAULTS.maxAttempts,
    retryBaseMs: options.retryBaseMs ?? RELAY_DEFAULTS.retryBaseMs,
    deliveryTimeoutMs: options.deliveryTimeoutMs ?? RELAY_DEFAULTS.deliveryTimeoutMs,
  };
  const batchSize = options.batchSize ?? RELAY_DEFAULTS.batchSize;
  let dispatched = 0;
  let dead = 0;
  // At most one attempt per event and pass, however short the backoff.
  const failed: string[] = [];
  while (dispatched + failed.length < batchSize && options.signal?.aborted !== true) {
    const outcome = await relayNext(db, subscribers, failed, settings);
    if (outcome === undefined) break;
    if (outcome.state === 'dispatched') dispatched += 1;
    else failed.push(outcome.id);
    if (outcome.state === 'dead') dead += 1;
  }
  return { dispatched, failed: failed.length, dead };
}

/** Relays the oldest event that is due and not in `skip`; undefined when there is none. */
function relayNext(
  db: Database,
  subscribers: readonly EventSubscriber[],
  skip: readonly string[],
  settings: Required<Pick<RelayOptions, 'maxAttempts' | 'retryBaseMs' | 'deliveryTimeoutMs'>>,
): Promise<Outcome | undefined> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(domainEvents)
      .where(
        and(
          isNull(domainEvents.dispatchedAt),
          lt(domainEvents.attempts, settings.maxAttempts),
          or(isNull(domainEvents.nextAttemptAt), sql`${domainEvents.nextAttemptAt} <= now()`),
          skip.length === 0 ? undefined : notInArray(domainEvents.id, [...skip]),
        ),
      )
      .orderBy(asc(domainEvents.occurredAt), asc(domainEvents.id))
      .limit(1)
      .for('update', { skipLocked: true });
    if (row === undefined) return undefined;
    const parsed = parseDomainEvent(row.type, row.payload);
    const delivered =
      parsed.ok &&
      (await deliver(
        {
          id: row.id,
          realmId: row.realmId,
          type: row.type,
          version: row.version,
          occurredAt: row.occurredAt,
          payload: parsed.event.payload,
        },
        subscribers,
        settings.deliveryTimeoutMs,
      ));
    const event = eq(domainEvents.id, row.id);
    if (delivered) {
      await tx
        .update(domainEvents)
        .set({ dispatchedAt: sql`clock_timestamp()` })
        .where(event);
      return { id: row.id, state: 'dispatched' };
    }
    await tx
      .update(domainEvents)
      .set({
        attempts: sql`${domainEvents.attempts} + 1`,
        nextAttemptAt: sql`clock_timestamp() + make_interval(secs => ${settings.retryBaseMs / 1000}::double precision * power(2, ${domainEvents.attempts}))`,
      })
      .where(event);
    return { id: row.id, state: row.attempts + 1 >= settings.maxAttempts ? 'dead' : 'failed' };
  });
}

/** True when every interested subscriber handled the event, all of them within the time limit. */
async function deliver(
  event: DispatchedEvent,
  subscribers: readonly EventSubscriber[],
  timeoutMs: number,
): Promise<boolean> {
  const interested = subscribers.filter((subscriber) => subscriber.handles.includes(event.type));
  const expired = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      expired.abort();
      resolve(false);
    }, timeoutMs);
  });
  const all = async (): Promise<boolean> => {
    for (const subscriber of interested) {
      if (expired.signal.aborted) return false;
      await subscriber.handle(event, expired.signal);
    }
    return true;
  };
  try {
    return await Promise.race([all(), timeout]);
  } catch {
    // The subscriber logs its own failure.
    return false;
  } finally {
    clearTimeout(timer);
  }
}
