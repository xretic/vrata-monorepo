// SPDX-License-Identifier: Apache-2.0
import { AlreadyConsumedError, type OidcAdapter } from '@vrata/db';
import { errors } from 'oidc-provider';
import { describe, expect, it, vi } from 'vitest';
import { refuseLostConsumeRace, refuseNul } from './adapter.js';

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

describe('NUL characters, which PostgreSQL cannot store', () => {
  const nul = String.fromCharCode(0);

  it('are found nowhere and stored nowhere, however deep', async () => {
    const find = vi.fn<OidcAdapter['find']>(() => Promise.resolve({ accountId: 'a' }));
    const upsert = vi.fn<OidcAdapter['upsert']>(() => Promise.resolve());
    const wrapped = refuseNul({ ...adapter(() => Promise.resolve()), find, upsert });
    expect(await wrapped.find(`code${nul}`)).toBeUndefined();
    await expect(wrapped.upsert('id', { params: { state: `x${nul}` } }, 60)).rejects.toBeInstanceOf(
      errors.InvalidRequest,
    );
    await expect(wrapped.upsert('id', { params: { list: [nul] } }, 60)).rejects.toThrow();
    expect(find).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('leaves everything else alone', async () => {
    const find = vi.fn<OidcAdapter['find']>(() => Promise.resolve({ accountId: 'a' }));
    const upsert = vi.fn<OidcAdapter['upsert']>(() => Promise.resolve());
    const wrapped = refuseNul({ ...adapter(() => Promise.resolve()), find, upsert });
    expect(await wrapped.find('code')).toEqual({ accountId: 'a' });
    await wrapped.upsert('id', { params: { state: 'x' } }, 60);
    expect(upsert).toHaveBeenCalledWith('id', { params: { state: 'x' } }, 60);
  });
});
