// SPDX-License-Identifier: Apache-2.0
// Gauges of the outbox (ADR-0017): `vrata.outbox.events` (type, state) and
// `vrata.outbox.oldest_waiting` in seconds. Read from the database when metrics are collected, so
// every replica reports the same and none reports an old value.

import { metrics, type BatchObservableCallback } from '@opentelemetry/api';
import type { OutboxBacklog } from '@vrata/db';
import type { Logger } from '@vrata/logger';

/** Returns a function that stops observing; call it before the database is closed. */
export function observeOutbox(
  backlog: () => Promise<readonly OutboxBacklog[]>,
  logger: Logger,
): () => void {
  const meter = metrics.getMeter('vrata-worker');
  const events = meter.createObservableGauge('vrata.outbox.events', {
    description: 'Undelivered events by type; dead ones are not tried any more',
  });
  const oldest = meter.createObservableGauge('vrata.outbox.oldest_waiting', {
    description: 'Age of the oldest event that is still tried',
    unit: 's',
  });
  const observed = [events, oldest];
  const callback: BatchObservableCallback = async (result) => {
    try {
      const entries = await backlog();
      for (const { type, waiting, dead } of entries) {
        result.observe(events, waiting, { type, state: 'waiting' });
        result.observe(events, dead, { type, state: 'dead' });
      }
      result.observe(oldest, Math.max(0, ...entries.map((entry) => entry.oldestWaitingSeconds)));
    } catch (error) {
      // A gap in the graph, not a failed scrape: the other metrics are still true.
      logger.warn({ err: error }, 'outbox metrics unavailable');
    }
  };
  meter.addBatchObservableCallback(callback, observed);
  return () => {
    meter.removeBatchObservableCallback(callback, observed);
  };
}
