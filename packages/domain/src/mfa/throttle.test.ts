// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { afterMfaFailure, DEFAULT_MFA_THROTTLE, mfaAttemptAllowed } from './throttle.js';

const start = new Date('2026-01-01T00:00:00Z');
const plus = (ms: number) => new Date(start.getTime() + ms);
const WINDOW = 15 * 60 * 1000;

describe('MFA attempt throttle', () => {
  it('defaults to 5 failures per 15 minutes', () => {
    expect(DEFAULT_MFA_THROTTLE).toEqual({ maxFailures: 5, windowMs: WINDOW });
  });

  it('SEC-AUTH-08: allows 5 failures, refuses the 6th attempt until the window ends', () => {
    let state = undefined as ReturnType<typeof afterMfaFailure> | undefined;
    for (let i = 0; i < 5; i += 1) {
      expect(mfaAttemptAllowed(state, plus(i * 1000))).toEqual({ allowed: true });
      state = afterMfaFailure(state, plus(i * 1000));
    }
    expect(state).toEqual({ windowStartedAt: start, failures: 5 });
    expect(mfaAttemptAllowed(state, plus(WINDOW - 1))).toEqual({
      allowed: false,
      retryAt: plus(WINDOW),
    });
    expect(mfaAttemptAllowed(state, plus(WINDOW))).toEqual({ allowed: true });
  });

  it('starts a new window after the old one ended', () => {
    const old = { windowStartedAt: start, failures: 4 };
    expect(afterMfaFailure(old, plus(WINDOW - 1))).toEqual({ windowStartedAt: start, failures: 5 });
    expect(afterMfaFailure(old, plus(WINDOW))).toEqual({
      windowStartedAt: plus(WINDOW),
      failures: 1,
    });
    expect(afterMfaFailure(undefined, start)).toEqual({ windowStartedAt: start, failures: 1 });
  });

  it('takes a custom policy', () => {
    const policy = { maxFailures: 1, windowMs: 1000 };
    const state = afterMfaFailure(undefined, start, policy);
    expect(mfaAttemptAllowed(state, plus(999), policy)).toEqual({
      allowed: false,
      retryAt: plus(1000),
    });
    expect(afterMfaFailure(state, plus(999), policy)).toEqual({
      windowStartedAt: start,
      failures: 2,
    });
    expect(afterMfaFailure(state, plus(1000), policy)).toEqual({
      windowStartedAt: plus(1000),
      failures: 1,
    });
  });
});
