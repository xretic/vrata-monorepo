// SPDX-License-Identifier: Apache-2.0
import type { AuditEvent } from './actions';

export interface AuditDay {
  /** `YYYY-MM-DD` in UTC. */
  readonly day: string;
  readonly events: readonly AuditEvent[];
}

/** Splits a newest-first list into UTC days and keeps the order. */
export function groupByDay(events: readonly AuditEvent[]): readonly AuditDay[] {
  const days = Map.groupBy(events, (event) =>
    new Date(event.occurredAt).toISOString().slice(0, 10),
  );
  return Array.from(days, ([day, dayEvents]) => ({ day, events: dayEvents }));
}
