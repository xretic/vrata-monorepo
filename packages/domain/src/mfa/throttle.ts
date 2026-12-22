// SPDX-License-Identifier: Apache-2.0
// Second-factor attempt limit (docs/architecture/mfa.md): 5 failures per 15 minutes per user.
// A window starts at the first failure; once it is full, attempts are refused until it ends.

export interface MfaThrottlePolicy {
  readonly maxFailures: number;
  readonly windowMs: number;
}

export const DEFAULT_MFA_THROTTLE: MfaThrottlePolicy = Object.freeze({
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
});

export interface MfaFailureState {
  readonly windowStartedAt: Date;
  readonly failures: number;
}

function current(state: MfaFailureState | undefined, now: Date, policy: MfaThrottlePolicy) {
  if (state === undefined) return undefined;
  return now.getTime() - state.windowStartedAt.getTime() < policy.windowMs ? state : undefined;
}

/** Whether an attempt may be checked now; `retryAt` says when a refused one may try again. */
export function mfaAttemptAllowed(
  state: MfaFailureState | undefined,
  now: Date,
  policy: MfaThrottlePolicy = DEFAULT_MFA_THROTTLE,
): { readonly allowed: true } | { readonly allowed: false; readonly retryAt: Date } {
  const live = current(state, now, policy);
  if (live === undefined || live.failures < policy.maxFailures) return { allowed: true };
  return { allowed: false, retryAt: new Date(live.windowStartedAt.getTime() + policy.windowMs) };
}

/** The state after one more failure: counted in the live window, or a new window from `now`. */
export function afterMfaFailure(
  state: MfaFailureState | undefined,
  now: Date,
  policy: MfaThrottlePolicy = DEFAULT_MFA_THROTTLE,
): MfaFailureState {
  const live = current(state, now, policy);
  return live === undefined
    ? { windowStartedAt: now, failures: 1 }
    : { windowStartedAt: live.windowStartedAt, failures: live.failures + 1 };
}
