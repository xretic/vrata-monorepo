// SPDX-License-Identifier: Apache-2.0
import type { KoaContextWithOIDC } from 'oidc-provider';
import { describe, expect, it } from 'vitest';
import { interactionPolicyWith, mfaPrompt, type MfaPolicy } from './mfa.js';

/** The reasons the prompt's checks raise for a context; only the fields the checks read. */
async function reasons(
  policy: MfaPolicy,
  session: { accountId?: string; amr?: string[] },
  acrValues?: string,
) {
  const ctx = {
    oidc: { session, params: acrValues === undefined ? {} : { acr_values: acrValues } },
  } as unknown as KoaContextWithOIDC;
  const raised: string[] = [];
  for (const check of mfaPrompt(policy).checks) {
    if (await check.check(ctx)) raised.push(check.reason);
  }
  return raised;
}

const policy = (required: boolean, enrolled: boolean): MfaPolicy & { calls: number } => {
  const result = {
    required,
    calls: 0,
    hasFactor: () => {
      result.calls += 1;
      return Promise.resolve(enrolled);
    },
  };
  return result;
};

describe('mfa prompt', () => {
  it('asks enrolled users for a code in any realm', async () => {
    expect(await reasons(policy(false, true), { accountId: 'u1', amr: ['pwd'] })).toEqual([
      'mfa_required',
    ]);
    expect(await reasons(policy(true, true), { accountId: 'u1', amr: ['pwd'] })).toEqual([
      'mfa_required',
    ]);
  });

  it('SEC-AUTH-11: asks users without a factor to enroll when the realm requires MFA', async () => {
    expect(await reasons(policy(true, false), { accountId: 'u1', amr: ['pwd'] })).toEqual([
      'mfa_enrollment_required',
    ]);
    expect(await reasons(policy(false, false), { accountId: 'u1', amr: ['pwd'] })).toEqual([]);
  });

  it('steps up when the client asks for acr_values=vrata:loa:2', async () => {
    expect(
      await reasons(policy(false, false), { accountId: 'u1' }, 'vrata:loa:1 vrata:loa:2'),
    ).toEqual(['mfa_enrollment_required']);
    expect(await reasons(policy(false, false), { accountId: 'u1' }, 'vrata:loa:1')).toEqual([]);
  });

  it('is satisfied once the session has otp, and waits for login without an account', async () => {
    const required = policy(true, true);
    expect(await reasons(required, { accountId: 'u1', amr: ['pwd', 'otp'] })).toEqual([]);
    expect(await reasons(required, {})).toEqual([]);
    expect(required.calls).toBe(0);
  });

  it('looks the factor up once per request for both checks', async () => {
    const counted = policy(true, false);
    await reasons(counted, { accountId: 'u1', amr: ['pwd'] });
    expect(counted.calls).toBe(1);
  });

  it('adds the prompt between login and consent only with a policy', () => {
    expect(interactionPolicyWith(undefined, 3_600).map((prompt) => prompt.name)).toEqual([
      'login',
      'consent',
    ]);
    expect(interactionPolicyWith(policy(false, false), 3_600).map((prompt) => prompt.name)).toEqual(
      ['login', 'mfa', 'consent'],
    );
  });
});
