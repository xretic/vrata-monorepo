// SPDX-License-Identifier: Apache-2.0
// Readiness: runs every `health.contributor@1` check with a timeout. A check that throws or hangs
// counts as `down` for that contributor only (the point fails open, ADR-0014).

import type { HealthContributor, HealthResult } from '@vrata/extensions';

const READINESS_TIMEOUT_MS = 2_000;

/** A contributor for a dependency the service cannot work without: `ping` rejects when it is down. */
export function dependencyCheck(name: string, ping: () => Promise<unknown>): HealthContributor {
  return { name, check: () => ping().then(() => ({ status: 'up' as const })) };
}

interface ReadinessCheck {
  readonly name: string;
  readonly status: HealthResult['status'];
}

export interface ReadinessReport {
  readonly status: 'up' | 'down';
  readonly checks: readonly ReadinessCheck[];
}

export async function checkReadiness(
  contributors: readonly HealthContributor[],
  timeoutMs: number = READINESS_TIMEOUT_MS,
): Promise<ReadinessReport> {
  const checks = await Promise.all(
    contributors.map(async (contributor): Promise<ReadinessCheck> => {
      const status = await runCheck(contributor, timeoutMs);
      // Only name and status leave the process; `detail` may still describe infrastructure.
      return { name: contributor.name, status };
    }),
  );
  const down = checks.some((check) => check.status === 'down');
  return { status: down ? 'down' : 'up', checks };
}

async function runCheck(
  contributor: HealthContributor,
  timeoutMs: number,
): Promise<HealthResult['status']> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'down'>((resolve) => {
    timer = setTimeout(() => {
      resolve('down');
    }, timeoutMs);
  });
  try {
    const result = await Promise.race([contributor.check().then((value) => value.status), timeout]);
    return isStatus(result) ? result : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

function isStatus(value: unknown): value is HealthResult['status'] {
  return value === 'up' || value === 'degraded' || value === 'down';
}
