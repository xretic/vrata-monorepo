// SPDX-License-Identifier: Apache-2.0
import { realmSettings } from '@vrata/contracts/realm-settings';
import { hashPassword, verifyPassword } from '@vrata/crypto';
import type { NewPassword, ResetResult } from '@vrata/db';
import { createBlocklist } from '@vrata/domain';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createPasswordReset } from './password-reset.js';

const settings = realmSettings.parse({});
const OLD = 'the old passphrase is long';
const NEW = 'a brand new passphrase here';
let oldHash: string;

beforeAll(async () => {
  oldHash = await hashPassword(OLD);
});

function setup(valid = true) {
  const chosen: NewPassword[] = [];
  const complete = vi.fn(
    async (
      _realmId: string,
      _token: string,
      choose: (current: string | undefined) => Promise<NewPassword>,
    ): Promise<ResetResult> => {
      if (!valid) return { ok: false, reason: 'invalid_token' };
      const result = await choose(oldHash);
      chosen.push(result);
      return result.ok ? { ok: true, userId: 'u1' } : { ok: false, reason: result.reason };
    },
  );
  const request = vi.fn(() => Promise.resolve());
  const reset = createPasswordReset({ blocklist: createBlocklist([]), request, complete });
  return { reset, complete, request, chosen };
}

describe('createPasswordReset', () => {
  it('stores the hash of the NFKC form of an acceptable new password', async () => {
    const { reset, chosen } = setup();
    expect(await reset.complete({ realmId: 'r1', settings, token: 't', password: NEW })).toEqual({
      ok: true,
    });
    const [result] = chosen;
    expect(result?.ok).toBe(true);
    expect(await verifyPassword(result?.ok === true ? result.hash : '', NEW)).toBe(true);
  });

  it('refuses the current password as the new one', async () => {
    const { reset } = setup();
    expect(await reset.complete({ realmId: 'r1', settings, token: 't', password: OLD })).toEqual({
      ok: false,
      reason: 'weak_password',
      detail: 'same_as_previous',
    });
  });

  it('SEC-AUTH-02: checks the policy before touching the token', async () => {
    const { reset, complete } = setup();
    expect(
      await reset.complete({ realmId: 'r1', settings, token: 't', password: 'short' }),
    ).toEqual({
      ok: false,
      reason: 'weak_password',
      detail: 'too_short',
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it('reports an invalid token and a broken realm policy', async () => {
    expect(
      await setup(false).reset.complete({ realmId: 'r1', settings, token: 't', password: NEW }),
    ).toEqual({
      ok: false,
      reason: 'invalid_token',
    });
    const broken = realmSettings.parse({ password: { minLength: 10 } });
    expect(
      await setup().reset.complete({ realmId: 'r1', settings: broken, token: 't', password: NEW }),
    ).toEqual({
      ok: false,
      reason: 'misconfigured',
    });
  });

  it('passes requests through', async () => {
    const { reset, request } = setup();
    await reset.request('r1', 'a@example.test');
    expect(request).toHaveBeenCalledWith('r1', 'a@example.test');
  });
});
