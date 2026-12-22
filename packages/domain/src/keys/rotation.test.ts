// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROTATION_POLICY,
  keysToGenerate,
  planRotation,
  type SigningKeyInfo,
} from './rotation.js';

const DAY = 86_400_000;
const NOW = new Date('2026-12-15T00:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

function key(
  kid: string,
  state: SigningKeyInfo['state'],
  extra: Partial<SigningKeyInfo> = {},
): SigningKeyInfo {
  return {
    kid,
    alg: 'ES256',
    state,
    createdAt: ago(200),
    activatedAt: state === 'next' ? null : ago(100),
    retiredAt: state === 'retired' ? ago(1) : null,
    ...extra,
  };
}

describe('keysToGenerate', () => {
  it('bootstraps an empty realm with an active and a next key per algorithm', () => {
    expect(keysToGenerate([])).toEqual([
      { alg: 'RS256', state: 'active', reason: 'no_active_key' },
      { alg: 'RS256', state: 'next', reason: 'no_next_key' },
      { alg: 'ES256', state: 'active', reason: 'no_active_key' },
      { alg: 'ES256', state: 'next', reason: 'no_next_key' },
    ]);
  });

  it('adds only the missing next key after a rotation', () => {
    expect(keysToGenerate([key('a', 'active'), key('r', 'retired')], ['ES256'])).toEqual([
      { alg: 'ES256', state: 'next', reason: 'no_next_key' },
    ]);
  });

  it('looks at each algorithm separately', () => {
    const keys = [
      key('rsa-a', 'active', { alg: 'RS256' }),
      key('rsa-n', 'next', { alg: 'RS256' }),
      key('ec-r', 'retired'),
    ];
    expect(keysToGenerate(keys)).toEqual([
      { alg: 'ES256', state: 'active', reason: 'no_active_key' },
      { alg: 'ES256', state: 'next', reason: 'no_next_key' },
    ]);
  });

  it('generates an active key when only a next key exists', () => {
    expect(keysToGenerate([key('n', 'next')], ['ES256'])).toEqual([
      { alg: 'ES256', state: 'active', reason: 'no_active_key' },
    ]);
  });

  it('generates nothing when every algorithm has an active and a next key', () => {
    expect(keysToGenerate([key('a', 'active'), key('n', 'next')], ['ES256'])).toEqual([]);
  });
});

describe('planRotation', () => {
  it('rotates a 90-day-old active key to a next key published for 24 h: retire first', () => {
    const keys = [
      key('a', 'active', { activatedAt: ago(90) }),
      key('n', 'next', { createdAt: ago(1) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([
      { action: 'retire', kid: 'a', reason: 'replaced' },
      { action: 'promote', kid: 'n', reason: 'rotation_due' },
    ]);
  });

  it('waits while the active key is younger than 90 days', () => {
    const keys = [
      key('a', 'active', { activatedAt: ago(89) }),
      key('n', 'next', { createdAt: ago(10) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([]);
  });

  it('waits until the next key has been in JWKS for 24 h', () => {
    const keys = [
      key('a', 'active', { activatedAt: ago(120) }),
      key('n', 'next', { createdAt: new Date(NOW.getTime() - DAY + 1) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([]);
  });

  it('promotes the oldest next key at once when there is no active key', () => {
    const keys = [
      key('newer', 'next', { createdAt: ago(1) }),
      key('older', 'next', { createdAt: ago(2) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([
      { action: 'promote', kid: 'older', reason: 'no_active_key' },
    ]);
  });

  it('removes a retired key only after the grace period', () => {
    const keys = [
      key('old', 'retired', { retiredAt: ago(2) }),
      key('recent', 'retired', { retiredAt: new Date(NOW.getTime() - 2 * DAY + 1) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([
      { action: 'remove', kid: 'old', reason: 'grace_elapsed' },
    ]);
  });

  it('falls back to createdAt when timestamps are missing', () => {
    const keys = [
      key('a', 'active', { activatedAt: null, createdAt: ago(91) }),
      key('n', 'next', { createdAt: ago(2) }),
      key('r', 'retired', { retiredAt: null, createdAt: ago(3) }),
    ];
    expect(planRotation(keys, NOW).map((step) => step.action)).toEqual([
      'retire',
      'promote',
      'remove',
    ]);
  });

  it('plans each algorithm independently', () => {
    const keys = [
      key('rsa-a', 'active', { alg: 'RS256', activatedAt: ago(1) }),
      key('rsa-n', 'next', { alg: 'RS256', createdAt: ago(1) }),
      key('ec-n', 'next', { alg: 'ES256', createdAt: ago(1) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([
      { action: 'promote', kid: 'ec-n', reason: 'no_active_key' },
    ]);
  });

  it('plans algorithms in a fixed order, each from its own keys', () => {
    const keys = [
      key('ec-r', 'retired', { retiredAt: ago(5) }),
      key('rsa-n', 'next', { alg: 'RS256', createdAt: ago(1) }),
    ];
    expect(planRotation(keys, NOW)).toEqual([
      { action: 'promote', kid: 'rsa-n', reason: 'no_active_key' },
      { action: 'remove', kid: 'ec-r', reason: 'grace_elapsed' },
    ]);
  });

  it('never leaves an algorithm with two active keys or touches a key twice', () => {
    const state = fc.constantFrom('next', 'active', 'retired');
    const keysArb = fc.uniqueArray(
      fc.record({
        kid: fc.string({ minLength: 1, maxLength: 4 }),
        alg: fc.constantFrom('RS256', 'ES256'),
        state,
        createdAt: fc.integer({ min: 0, max: 400 }).map((days) => ago(days)),
        activatedAt: fc.option(
          fc.integer({ min: 0, max: 400 }).map((days) => ago(days)),
          { nil: null },
        ),
        retiredAt: fc.option(
          fc.integer({ min: 0, max: 400 }).map((days) => ago(days)),
          { nil: null },
        ),
      }),
      { selector: (k) => k.kid, maxLength: 8 },
    );
    fc.assert(
      fc.property(keysArb, (raw) => {
        // At most one active key per algorithm, as the database guarantees.
        const seen = new Set<string>();
        const keys = raw.filter(
          (k) => k.state !== 'active' || (!seen.has(k.alg) && seen.add(k.alg)),
        );
        const plan = planRotation(keys, NOW, DEFAULT_ROTATION_POLICY);
        const touched = plan.map((step) => step.kid);
        expect(new Set(touched).size).toBe(touched.length);
        const after = keys.map((k) => {
          const step = plan.find((s) => s.kid === k.kid);
          if (step === undefined) return k.state;
          return step.action === 'promote'
            ? 'active'
            : step.action === 'retire'
              ? 'retired'
              : 'removed';
        });
        for (const alg of ['RS256', 'ES256']) {
          const active = keys.filter((k, i) => k.alg === alg && after[i] === 'active');
          expect(active.length).toBeLessThanOrEqual(1);
        }
      }),
    );
  });
});
