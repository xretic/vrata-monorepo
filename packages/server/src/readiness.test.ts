// SPDX-License-Identifier: Apache-2.0
import type { HealthContributor, HealthResult } from '@vrata/extensions';
import { describe, expect, it } from 'vitest';
import { checkReadiness, dependencyCheck } from './readiness.js';

function contributor(name: string, check: () => Promise<HealthResult>): HealthContributor {
  return { name, check };
}

describe('checkReadiness', () => {
  it('is up when every contributor is up or degraded', async () => {
    const report = await checkReadiness([
      contributor('a', () => Promise.resolve({ status: 'up' })),
      contributor('b', () => Promise.resolve({ status: 'degraded' })),
    ]);
    expect(report).toEqual({
      status: 'up',
      checks: [
        { name: 'a', status: 'up' },
        { name: 'b', status: 'degraded' },
      ],
    });
  });

  it('counts a throwing check as down without failing the probe', async () => {
    const report = await checkReadiness([
      contributor('a', () => Promise.reject(new Error('connection refused'))),
    ]);
    expect(report).toEqual({ status: 'down', checks: [{ name: 'a', status: 'down' }] });
  });

  it('a dependency is up while its ping resolves', async () => {
    const report = await checkReadiness([
      dependencyCheck('database', () => Promise.resolve()),
      dependencyCheck('valkey', () => Promise.reject(new Error('gone'))),
    ]);
    expect(report.checks).toEqual([
      { name: 'database', status: 'up' },
      { name: 'valkey', status: 'down' },
    ]);
  });

  it('counts a hanging check as down after the timeout', async () => {
    const report = await checkReadiness(
      [contributor('slow', () => new Promise<HealthResult>(() => undefined))],
      10,
    );
    expect(report.status).toBe('down');
  });

  it('counts a malformed result as down', async () => {
    const report = await checkReadiness([
      contributor('odd', () => Promise.resolve({ status: 'fine' } as unknown as HealthResult)),
    ]);
    expect(report.status).toBe('down');
  });
});
