// SPDX-License-Identifier: Apache-2.0
// Readiness from the health contributors of the registry (health.contributor@1, ADR-0014). The
// point fails open: a contributor that throws, hangs or answers nonsense is reported `down`, it
// never crashes or blocks the probe.

import type { HealthContributor, HealthResult } from '@vrata/extensions';

type Status = HealthResult['status'];

export interface Readiness {
  readonly status: Status;
  /** Contributor name → status. No `detail`: nothing needs it yet. */
  readonly checks: Readonly<Record<string, Status>>;
}

const SEVERITY: Readonly<Record<Status, number>> = { up: 0, degraded: 1, down: 2 };
const TIMED_OUT = Symbol('timed out');

function isStatus(value: unknown): value is Status {
  return value === 'up' || value === 'degraded' || value === 'down';
}

function worse(a: Status, b: Status): Status {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

async function check(contributor: HealthContributor, timeoutMs: number): Promise<Status> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => {
      resolve(TIMED_OUT);
    }, timeoutMs);
  });
  try {
    // `Promise.resolve().then` also turns a synchronous throw into a rejection. A late
    // rejection after the timeout is still handled: race subscribes to both promises.
    const result: unknown = await Promise.race([
      Promise.resolve().then(() => contributor.check()),
      timeout,
    ]);
    if (result === TIMED_OUT) return 'down';
    const status =
      typeof result === 'object' && result !== null && 'status' in result
        ? result.status
        : undefined;
    return isStatus(status) ? status : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export async function checkReadiness(
  contributors: readonly HealthContributor[],
  timeoutMs: number,
): Promise<Readiness> {
  const results = await Promise.all(
    contributors.map(
      async (contributor) => [contributor.name, await check(contributor, timeoutMs)] as const,
    ),
  );
  // A Map, so a contributor named like an Object.prototype key cannot change the result.
  const checks = new Map<string, Status>();
  let status: Status = 'up';
  for (const [name, result] of results) {
    const previous = checks.get(name);
    checks.set(name, previous === undefined ? result : worse(previous, result));
    status = worse(status, result);
  }
  return { status, checks: Object.fromEntries(checks) };
}

/**
 * Concurrent probes share one run of the checks, so a caller looping on /readyz cannot
 * multiply the load the checks put on the database or Valkey (threat model TB2 containment).
 */
export function createReadinessProbe(
  contributors: readonly HealthContributor[],
  timeoutMs: number,
): () => Promise<Readiness> {
  let inFlight: Promise<Readiness> | undefined;
  return () => {
    inFlight ??= checkReadiness(contributors, timeoutMs).finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };
}
