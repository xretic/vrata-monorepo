// SPDX-License-Identifier: Apache-2.0
// The `maintenance` queue's jobs (B1.18). Each one is idempotent and bounded, so a job that runs
// twice, or on two workers, does no harm. They only report counts: no personal data, no IDs.
// Audit-chain verification is not here: it stays the operator's `vrata audit verify` command,
// so the worker role never reads audit events (decision of 2026-12-17).

import type { PurgeResult, RelayResult } from '@vrata/db';

export interface ScheduledJob {
  /** Stable name: also the BullMQ job scheduler id, so replicas never duplicate it. */
  readonly name: string;
  readonly everyMs: number;
  /** Counts of what the run did, for metrics and the log line. `signal`: the worker is stopping. */
  run(signal: AbortSignal): Promise<Readonly<Record<string, number>>>;
}

export interface MaintenanceDeps {
  relay(signal: AbortSignal): Promise<RelayResult>;
  purge(): Promise<PurgeResult>;
  rotateKeys(): Promise<readonly { readonly actions: readonly unknown[] }[]>;
  /** Without subscribers the relay would mark every event dispatched and lose it: no relay. */
  readonly hasSubscribers: boolean;
  /** Relay batch size; a full batch means there is more, up to `maxRelayPasses` per run. */
  readonly relayBatchSize: number;
  /** A relay run ends after the event in hand once it took this long; RELAY_BUDGET_MS by default. */
  readonly relayBudgetMs?: number;
}

/**
 * The queue runs one job at a time. With a mail server that accepts connections and then hangs, a
 * run would hold it for hours, and key rotation with it; the rest waits for the next tick.
 */
const RELAY_BUDGET_MS = 60_000;

const MAX_RELAY_PASSES = 20;

export const SCHEDULE = Object.freeze({
  'outbox-relay': 5_000,
  'purge-expired': 15 * 60_000,
  'rotate-signing-keys': 60 * 60_000,
});

export function maintenanceJobs(deps: MaintenanceDeps): readonly ScheduledJob[] {
  const relay: ScheduledJob = {
    name: 'outbox-relay',
    everyMs: SCHEDULE['outbox-relay'],
    run: async (stopping) => {
      const budget = AbortSignal.timeout(deps.relayBudgetMs ?? RELAY_BUDGET_MS);
      const signal = AbortSignal.any([stopping, budget]);
      let dispatched = 0;
      let failed = 0;
      let dead = 0;
      for (let pass = 0; pass < MAX_RELAY_PASSES; pass += 1) {
        if (signal.aborted) break;
        const result = await deps.relay(signal);
        dispatched += result.dispatched;
        failed += result.failed;
        dead += result.dead;
        if (result.dispatched + result.failed < deps.relayBatchSize) break;
      }
      return { dispatched, failed, dead };
    },
  };
  const purge: ScheduledJob = {
    name: 'purge-expired',
    everyMs: SCHEDULE['purge-expired'],
    run: async () => ({ ...(await deps.purge()) }),
  };
  const rotate: ScheduledJob = {
    name: 'rotate-signing-keys',
    everyMs: SCHEDULE['rotate-signing-keys'],
    run: async () => {
      const realms = await deps.rotateKeys();
      return {
        realms: realms.length,
        actions: realms.reduce((sum, realm) => sum + realm.actions.length, 0),
      };
    },
  };
  return deps.hasSubscribers ? [relay, purge, rotate] : [purge, rotate];
}
