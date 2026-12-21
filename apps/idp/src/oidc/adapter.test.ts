// SPDX-License-Identifier: Apache-2.0
import { AlreadyConsumedError, type OidcAdapter } from '@vrata/db';
import { errors } from 'oidc-provider';
import { describe, expect, it, vi } from 'vitest';
import { refuseLostConsumeRace } from './adapter.js';

function adapter(consume: OidcAdapter['consume']): OidcAdapter {
  const none = () => Promise.resolve(undefined);
  return {
    upsert: () => Promise.resolve(),
    find: none,
    findByUid: none,
    findByUserCode: none,
    consume,
    destroy: () => Promise.resolve(),
    revokeByGrantId: () => Promise.resolve(),
  };
}

describe('SEC-PROT-04/05: parallel redemption of one code or refresh token', () => {
  it('answers invalid_grant to the request that lost the race and reports it', async () => {
    const onRace = vi.fn();
    const wrapped = refuseLostConsumeRace(
      adapter(() => Promise.reject(new AlreadyConsumedError('RefreshToken'))),
      onRace,
    );
    await expect(wrapped.consume('rt-1')).rejects.toBeInstanceOf(errors.InvalidGrant);
    expect(onRace).toHaveBeenCalledWith('RefreshToken');
  });

  it('answers a lost pushed-request race like upstream: invalid_request_uri', async () => {
    const wrapped = refuseLostConsumeRace(
      adapter(() => Promise.reject(new AlreadyConsumedError('PushedAuthorizationRequest'))),
      () => undefined,
    );
    await expect(wrapped.consume('par-1')).rejects.toBeInstanceOf(errors.InvalidRequestUri);
  });

  it('passes a won race and other failures through unchanged', async () => {
    const onRace = vi.fn();
    await expect(
      refuseLostConsumeRace(
        adapter(() => Promise.resolve()),
        onRace,
      ).consume('c-1'),
    ).resolves.toBeUndefined();
    const down = new Error('connection lost');
    await expect(
      refuseLostConsumeRace(
        adapter(() => Promise.reject(down)),
        onRace,
      ).consume('c-1'),
    ).rejects.toBe(down);
    expect(onRace).not.toHaveBeenCalled();
  });
});
