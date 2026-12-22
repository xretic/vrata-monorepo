// SPDX-License-Identifier: Apache-2.0
// events.subscriber@1 (ADR-0014 catalog, ADR-0017). The worker's outbox relay hands every
// domain event to each subscriber whose `handles` matches. Delivery is at least once: a
// subscriber must be idempotent by `event.id`.

import { defineExtensionPoint } from '../define.js';

/** A dispatched domain event. The payload is validated against `@vrata/contracts/events`. */
export interface DispatchedEvent {
  /** UUIDv7, also the idempotency key. */
  readonly id: string;
  readonly realmId: string;
  readonly type: string;
  readonly version: number;
  readonly occurredAt: Date;
  readonly payload: unknown;
}

export interface EventSubscriber {
  /** Stable name, used in logs and metrics. */
  readonly name: string;
  /** Event types this subscriber wants (exact names). */
  readonly handles: readonly string[];
  /**
   * Throwing leaves the event undispatched; the relay retries it later. `signal` aborts when the
   * delivery ran out of time and counts as failed: stop then, or the retry does the work twice.
   */
  handle(event: DispatchedEvent, signal: AbortSignal): Promise<void>;
}

export const eventsSubscriberPoint = defineExtensionPoint<EventSubscriber, 'many'>({
  id: 'events.subscriber',
  version: 1,
  cardinality: 'many',
  // A failing subscriber delays only the events it handles; it never stops the worker.
  failure: 'open',
  defaults: [],
});
