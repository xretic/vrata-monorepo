// SPDX-License-Identifier: Apache-2.0
import type { HealthContributor } from '@vrata/extensions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkReadiness, createReadinessProbe } from './readiness.js';

const contributor = (name: string, check: HealthContributor['check']): HealthContributor => ({
  name,
  check,
});

describe('checkReadiness', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is up with no contributors, and reports each contributor by name', async () => {
    expect(await checkReadiness([], 2_000)).toEqual({ status: 'up', checks: {} });
    expect(
      await checkReadiness(
        [
          contributor('db', () => Promise.resolve({ status: 'up' })),
          contributor('cache', () => Promise.resolve({ status: 'degraded', detail: 'slow' })),
        ],
        2_000,
      ),
    ).toEqual({ status: 'degraded', checks: { db: 'up', cache: 'degraded' } });
  });

  it('counts a throwing, malformed or hanging check as down (fail open, never crash)', async () => {
    const pending = checkReadiness(
      [
        contributor('throws', () => Promise.reject(new Error('connection refused'))),
        contributor('sync-throws', () => {
          throw new Error('boom');
        }),
        contributor('malformed', () => Promise.resolve({ status: 'fine' } as never)),
        contributor('bare-string', () => Promise.resolve('up' as never)),
        contributor(
          'rejects-late',
          () =>
            new Promise((_resolve, reject) => {
              setTimeout(() => {
                reject(new Error('too late'));
              }, 5_000);
            }),
        ),
        contributor('hangs', () => new Promise(() => undefined)),
        contributor('ok', () => Promise.resolve({ status: 'up' })),
      ],
      2_000,
    );
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await pending).toEqual({
      status: 'down',
      checks: {
        throws: 'down',
        'sync-throws': 'down',
        malformed: 'down',
        'bare-string': 'down',
        'rejects-late': 'down',
        hangs: 'down',
        ok: 'up',
      },
    });
    // The late rejection must not surface as an unhandled rejection (Vitest fails the run).
    await vi.advanceTimersByTimeAsync(5_000);
  });

  it('keeps the worst status when two contributors share a name', async () => {
    const result = await checkReadiness(
      [
        contributor('db', () => Promise.resolve({ status: 'down' })),
        contributor('db', () => Promise.resolve({ status: 'up' })),
      ],
      2_000,
    );
    expect(result).toEqual({ status: 'down', checks: { db: 'down' } });
  });

  it('lets concurrent probes share one run of the checks', async () => {
    const check = vi.fn(() => Promise.resolve({ status: 'up' as const }));
    const probe = createReadinessProbe([contributor('db', check)], 2_000);

    const [first, second] = await Promise.all([probe(), probe()]);
    await probe();

    expect(first).toBe(second);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
