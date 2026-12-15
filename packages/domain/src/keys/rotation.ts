// SPDX-License-Identifier: Apache-2.0
// Signing key lifecycle per realm (B1.8, docs/security/cryptography.md#signing-key-lifecycle):
// next → active → retired → removed. Pure decisions with reasons; the idp generates keys (it
// alone holds private key material) and the worker applies state changes.

export type SigningAlgorithm = 'RS256' | 'ES256';
export type KeyState = 'next' | 'active' | 'retired';

export interface SigningKeyInfo {
  readonly kid: string;
  readonly alg: SigningAlgorithm;
  readonly state: KeyState;
  readonly createdAt: Date;
  readonly activatedAt: Date | null;
  readonly retiredAt: Date | null;
}

export interface RotationPolicy {
  /** An active key is replaced after this long (default 90 days). */
  readonly rotateAfterMs: number;
  /** A next key is published in JWKS at least this long before it signs (default 24 h). */
  readonly publishBeforeActivateMs: number;
  /** A retired key stays in JWKS this long: max signed-token TTL + 24 h (default 2 days). */
  readonly retiredGraceMs: number;
}

const DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_ROTATION_POLICY: RotationPolicy = Object.freeze({
  rotateAfterMs: 90 * DAY,
  publishBeforeActivateMs: DAY,
  retiredGraceMs: 2 * DAY,
});

export const SIGNING_ALGORITHMS: readonly SigningAlgorithm[] = Object.freeze(['RS256', 'ES256']);

export interface KeyToGenerate {
  readonly alg: SigningAlgorithm;
  /** `active` only when the realm cannot sign with this algorithm at all. */
  readonly state: 'active' | 'next';
  readonly reason: 'no_active_key' | 'no_next_key';
}

/** What the idp must generate so that every algorithm has an active and a next key. */
export function keysToGenerate(
  keys: readonly SigningKeyInfo[],
  algorithms: readonly SigningAlgorithm[] = SIGNING_ALGORITHMS,
): KeyToGenerate[] {
  const plan: KeyToGenerate[] = [];
  for (const alg of algorithms) {
    const ofAlg = keys.filter((key) => key.alg === alg);
    if (!ofAlg.some((key) => key.state === 'active')) {
      plan.push({ alg, state: 'active', reason: 'no_active_key' });
    }
    if (!ofAlg.some((key) => key.state === 'next')) {
      plan.push({ alg, state: 'next', reason: 'no_next_key' });
    }
  }
  return plan;
}

export type RotationAction =
  | { readonly action: 'retire'; readonly kid: string; readonly reason: 'replaced' }
  | {
      readonly action: 'promote';
      readonly kid: string;
      readonly reason: 'rotation_due' | 'no_active_key';
    }
  | { readonly action: 'remove'; readonly kid: string; readonly reason: 'grace_elapsed' };

function oldestFirst(a: SigningKeyInfo, b: SigningKeyInfo): number {
  return a.createdAt.getTime() - b.createdAt.getTime();
}

/**
 * State changes due at `now`. For each algorithm: promote the oldest next key when the active
 * key is due for rotation and the next key has been published long enough (retiring the active
 * key first), or at once when there is no active key; remove retired keys whose grace period
 * has elapsed. Actions are in the order they must be applied.
 */
export function planRotation(
  keys: readonly SigningKeyInfo[],
  now: Date,
  policy: RotationPolicy = DEFAULT_ROTATION_POLICY,
): RotationAction[] {
  const at = now.getTime();
  const plan: RotationAction[] = [];
  for (const alg of SIGNING_ALGORITHMS) {
    const ofAlg = keys.filter((key) => key.alg === alg);
    const active = ofAlg.find((key) => key.state === 'active');
    const [next] = ofAlg.filter((key) => key.state === 'next').sort(oldestFirst);
    if (next !== undefined) {
      if (active === undefined) {
        plan.push({ action: 'promote', kid: next.kid, reason: 'no_active_key' });
      } else {
        const activeSince = (active.activatedAt ?? active.createdAt).getTime();
        const due = at - activeSince >= policy.rotateAfterMs;
        const published = at - next.createdAt.getTime() >= policy.publishBeforeActivateMs;
        if (due && published) {
          plan.push({ action: 'retire', kid: active.kid, reason: 'replaced' });
          plan.push({ action: 'promote', kid: next.kid, reason: 'rotation_due' });
        }
      }
    }
    for (const key of ofAlg) {
      if (key.state !== 'retired') continue;
      const retiredSince = (key.retiredAt ?? key.createdAt).getTime();
      if (at - retiredSince >= policy.retiredGraceMs) {
        plan.push({ action: 'remove', kid: key.kid, reason: 'grace_elapsed' });
      }
    }
  }
  return plan;
}
