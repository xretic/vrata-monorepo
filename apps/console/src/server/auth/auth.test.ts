// SPDX-License-Identifier: Apache-2.0
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { OidcClient, RefreshResult } from './oidc';
import { createSeal } from './seal';
import {
  ABSOLUTE_SECONDS,
  createSessionStore,
  IDLE_SECONDS,
  type KeyValue,
  type Session,
} from './session-store';
import { createSessions } from './sessions';
import { withoutDetails } from './valkey';

// Obviously fake: every byte is the same.
const fakeKey = (byte: number) => Buffer.alloc(32, byte).toString('base64');
const ID_A = 'a'.repeat(43);
const ID_B = 'b'.repeat(43);
const KEY_A = `vrata:console:session:${ID_A}`;

/** Valkey in memory, with expiry. */
class MemoryValkey implements KeyValue {
  readonly entries = new Map<string, { value: string; expiresAt: number }>();
  broken = false;
  /** Answers reads but refuses writes, like a full disk or a replica. */
  readOnly = false;
  private refuse(name: string, key: string): Promise<never> {
    // ioredis attaches the command to the error in the same way.
    const error = new Error('READONLY');
    return Promise.reject(Object.assign(error, { command: { name, args: [key] } }));
  }
  get(key: string) {
    if (this.broken) return Promise.reject(new Error('connection lost'));
    return Promise.resolve(this.live(key)?.value ?? null);
  }
  set(key: string, value: string, ttlMs: number, when: 'new' | 'exists') {
    if (this.readOnly) return this.refuse('set', key);
    if ((this.live(key) !== undefined) !== (when === 'exists')) return Promise.resolve(false);
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
    return Promise.resolve(true);
  }
  expire(key: string, ttlMs: number) {
    const entry = this.live(key);
    if (entry !== undefined) entry.expiresAt = Date.now() + ttlMs;
    return Promise.resolve();
  }
  delete(key: string) {
    if (this.readOnly) return this.refuse('del', key);
    this.entries.delete(key);
    return Promise.resolve();
  }
  private live(key: string) {
    const entry = this.entries.get(key);
    return entry !== undefined && entry.expiresAt > Date.now() ? entry : undefined;
  }
}

const seconds = () => Math.floor(Date.now() / 1_000);
const newSession = (change: Partial<Session> = {}): Session => ({
  subject: 'admin-1',
  accessToken: 'fake-access-1',
  accessTokenExpiresAt: seconds() + 300,
  refreshToken: 'fake-refresh-1',
  createdAt: seconds(),
  ...change,
});
const advance = (by: number) => vi.setSystemTime(Date.now() + by * 1_000);

const oidc = {
  start: vi.fn<OidcClient['start']>(),
  finish: vi.fn<OidcClient['finish']>(),
  refresh: vi.fn<OidcClient['refresh']>(),
  revoke: vi.fn<OidcClient['revoke']>(),
  endSessionUrl: vi.fn<OidcClient['endSessionUrl']>(),
  newSessionId: vi.fn<OidcClient['newSessionId']>(),
};

let valkey: MemoryValkey;
const seal = createSeal([fakeKey(1)]);
const store = () => createSessionStore(valkey, seal);
const sessions = () =>
  createSessions({ oidc, store: store(), seal, wait: () => Promise.resolve() });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') });
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  valkey = new MemoryValkey();
  oidc.start.mockResolvedValue({
    url: new URL('https://auth.example.com/realms/system/protocol/openid-connect/auth'),
    signIn: { state: 's', nonce: 'n', codeVerifier: 'v' },
  });
  oidc.finish.mockImplementation(() => Promise.resolve(newSession()));
  oidc.newSessionId.mockReturnValue(ID_A);
  oidc.endSessionUrl.mockResolvedValue(new URL('https://auth.example.com/logout'));
  oidc.refresh.mockImplementation((session) =>
    Promise.resolve({
      ok: true,
      session: {
        ...session,
        accessToken: 'fake-access-2',
        refreshToken: 'fake-refresh-2',
        accessTokenExpiresAt: seconds() + 300,
      },
    }),
  );
});

describe('seal', () => {
  const schema = z.object({ value: z.string() });
  const later = () => new Date(Date.now() + 60_000);

  it('opens only with the same key, for the same purpose, before it expires', async () => {
    const sealed = await seal.seal('sign-in', { value: 'secret' }, later());
    expect(sealed).not.toContain('secret');
    await expect(seal.open('sign-in', sealed, schema)).resolves.toEqual({ value: 'secret' });
    await expect(seal.open(`session:${ID_A}`, sealed, schema)).resolves.toBeUndefined();
    await expect(createSeal([fakeKey(2)]).open('sign-in', sealed, schema)).resolves.toBeUndefined();
    advance(61);
    await expect(seal.open('sign-in', sealed, schema)).resolves.toBeUndefined();
  });

  it('opens what an older key sealed, and seals with the newest', async () => {
    const old = await seal.seal('sign-in', { value: 'secret' }, later());
    const rotated = createSeal([fakeKey(2), fakeKey(1)]);
    await expect(rotated.open('sign-in', old, schema)).resolves.toEqual({ value: 'secret' });
    const fresh = await rotated.seal('sign-in', { value: 'secret' }, later());
    await expect(seal.open('sign-in', fresh, schema)).resolves.toBeUndefined();
  });

  it('refuses a changed value, and a token that claims to need no encryption', async () => {
    const sealed = await seal.seal('sign-in', { value: 'secret' }, later());
    const parts = sealed.split('.');
    const flipped = (parts[3] ?? '').startsWith('A') ? 'B' : 'A';
    parts[3] = `${flipped}${(parts[3] ?? '').slice(1)}`;
    await expect(seal.open('sign-in', parts.join('.'), schema)).resolves.toBeUndefined();
    const none = `${btoa('{"alg":"none"}').replace(/=/g, '')}.${btoa('{"aud":"sign-in"}').replace(/=/g, '')}.`;
    await expect(seal.open('sign-in', none, schema)).resolves.toBeUndefined();
  });
});

describe('session store', () => {
  it('SEC-SESS-04: keeps tokens encrypted and bound to their session ID', async () => {
    await store().create(ID_A, newSession());
    const stored = valkey.entries.get(KEY_A);
    expect(stored?.value).not.toContain('fake-');
    if (stored !== undefined) valkey.entries.set(`vrata:console:session:${ID_B}`, stored);
    await expect(store().read(ID_B)).resolves.toBeUndefined();
    await expect(store().read(ID_A)).resolves.toMatchObject({ accessToken: 'fake-access-1' });
  });

  it('SEC-SESS-05: ends after 30 idle minutes', async () => {
    await store().create(ID_A, newSession());
    advance(IDLE_SECONDS - 1);
    await expect(store().read(ID_A)).resolves.toBeDefined();
    advance(IDLE_SECONDS - 1);
    await expect(store().read(ID_A)).resolves.toBeDefined();
    advance(IDLE_SECONDS + 1);
    await expect(store().read(ID_A)).resolves.toBeUndefined();
  });

  it('SEC-SESS-05: ends after 12 hours, however active', async () => {
    await store().create(ID_A, newSession());
    const step = IDLE_SECONDS / 2;
    for (let passed = step; passed < ABSOLUTE_SECONDS; passed += step) {
      advance(step);
      await expect(store().read(ID_A)).resolves.toBeDefined();
    }
    advance(step);
    await expect(store().read(ID_A)).resolves.toBeUndefined();
  });

  it('does not bring back a session that was signed out during a refresh', async () => {
    await store().create(ID_A, newSession());
    await store().delete(ID_A);
    await expect(store().update(ID_A, newSession())).resolves.toBe(false);
    await expect(store().read(ID_A)).resolves.toBeUndefined();
  });

  it('SEC-PROT-05: a late holder does not take away the lock of the next one', async () => {
    const late = await store().lock(ID_A);
    await expect(store().lock(ID_A)).resolves.toBeUndefined();
    advance(31);
    await expect(store().lock(ID_A)).resolves.toBeDefined();
    if (late !== undefined) await store().unlock(ID_A, late);
    await expect(store().lock(ID_A)).resolves.toBeUndefined();
  });

  it('SEC-DATA-03: errors of the store carry no session ID', async () => {
    valkey.readOnly = true;
    const error: unknown = await withoutDetails(valkey)
      .delete(KEY_A)
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(inspect(error, { depth: null, showHidden: true })).not.toContain(ID_A);
  });
});

describe('signing in', () => {
  it('SEC-SESS-02: gives a new session ID and ends the old session', async () => {
    await store().create(ID_B, newSession());
    const { cookie } = await sessions().startSignIn('/realms/default/users');
    await expect(sessions().finishSignIn('?code=c&state=s', cookie, ID_B)).resolves.toEqual({
      id: ID_A,
      returnTo: '/realms/default/users',
    });
    expect(oidc.finish).toHaveBeenCalledWith('?code=c&state=s', {
      state: 's',
      nonce: 'n',
      codeVerifier: 'v',
      returnTo: '/realms/default/users',
    });
    await expect(store().read(ID_B)).resolves.toBeUndefined();
    await expect(store().read(ID_A)).resolves.toBeDefined();
  });

  it.each([undefined, 'garbage'])(
    'refuses an answer that this browser did not ask for (cookie: %s)',
    async (cookie) => {
      await expect(sessions().finishSignIn('?code=c', cookie, undefined)).resolves.toBeUndefined();
      expect(oidc.finish).not.toHaveBeenCalled();
    },
  );

  it.each(['https://evil.example', '//evil.example', '/auth/logout', null])(
    'SEC-WEB-06: never returns to %s',
    async (returnTo) => {
      const { cookie } = await sessions().startSignIn(returnTo);
      const finished = await sessions().finishSignIn('?code=c', cookie, undefined);
      expect(finished?.returnTo).toBe('/');
    },
  );
});

describe('using a session', () => {
  it.each([undefined, '', 'short', `${ID_A}x`, '../../../etc'])(
    'does not ask Valkey about %j',
    async (id) => {
      const get = vi.spyOn(valkey, 'get');
      await expect(sessions().read(id)).resolves.toEqual({ state: 'signed-out' });
      expect(get).not.toHaveBeenCalled();
    },
  );

  it('SEC-PROT-05: parallel requests send the refresh token once', async () => {
    await store().create(ID_A, newSession());
    advance(290);
    // Two console instances with five requests each.
    const instances = [sessions(), sessions()];
    const all = await Promise.all(
      instances.flatMap((instance) => Array.from({ length: 5 }, () => instance.read(ID_A))),
    );
    expect(oidc.refresh).toHaveBeenCalledTimes(1);
    for (const access of all) expect(access).toMatchObject({ accessToken: 'fake-access-2' });
    await sessions().read(ID_A);
    expect(oidc.refresh).toHaveBeenCalledTimes(1);
  });

  it.each<[Extract<RefreshResult, { ok: false }>['reason'], string, boolean]>([
    ['failed', 'signed-out', false],
    ['not-sent', 'unavailable', true],
  ])('SEC-PROT-05: when a refresh is %s, the session is %s', async (reason, state, kept) => {
    await store().create(ID_A, newSession());
    advance(290);
    oidc.refresh.mockResolvedValue({ ok: false, reason });
    await expect(sessions().read(ID_A)).resolves.toEqual({ state });
    expect(valkey.entries.has(KEY_A)).toBe(kept);
  });

  it('SEC-PROT-05: keeps no used refresh token when the new one cannot be stored', async () => {
    await store().create(ID_A, newSession());
    advance(290);
    vi.spyOn(valkey, 'set').mockImplementation((key, value, ttlMs, when) =>
      when === 'exists'
        ? Promise.reject(new Error('timeout'))
        : MemoryValkey.prototype.set.call(valkey, key, value, ttlMs, when),
    );
    await expect(sessions().read(ID_A)).resolves.toEqual({ state: 'unavailable' });
    expect(valkey.entries.has(KEY_A)).toBe(false);
  });

  it('SEC-PROT-05: does not refresh when the lock could run out meanwhile', async () => {
    await store().create(ID_A, newSession());
    advance(290);
    vi.spyOn(valkey, 'expire').mockImplementation(() => {
      advance(20);
      return Promise.resolve();
    });
    await expect(sessions().read(ID_A)).resolves.toEqual({ state: 'unavailable' });
    expect(oidc.refresh).not.toHaveBeenCalled();
  });

  it('gives no token to a request that was waiting when the administrator signed out', async () => {
    await store().create(ID_A, newSession());
    advance(290);
    oidc.refresh.mockImplementation(async (session) => {
      await store().delete(ID_A);
      return { ok: true, session };
    });
    await expect(sessions().read(ID_A)).resolves.toEqual({ state: 'signed-out' });
  });

  it('ends the session and its refresh token when admin-api refuses it', async () => {
    await store().create(ID_A, newSession());
    await sessions().drop(ID_A);
    expect(oidc.revoke).toHaveBeenCalledOnce();
    expect(valkey.entries.has(KEY_A)).toBe(false);
  });

  it('lets nobody in when Valkey is away, and logs no session ID', async () => {
    valkey.broken = true;
    await expect(sessions().read(ID_A)).resolves.toEqual({ state: 'unavailable' });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(ID_A);
  });
});

describe('signing out', () => {
  it('ends the session here and at the idp', async () => {
    await store().create(ID_A, newSession());
    const url = await sessions().signOut(ID_A);
    expect(url.href).toBe('https://auth.example.com/logout');
    expect(oidc.revoke).toHaveBeenCalledOnce();
    await expect(sessions().read(ID_A)).resolves.toEqual({ state: 'signed-out' });
  });

  it('ends the session here and at the idp even if revoking fails', async () => {
    await store().create(ID_A, newSession());
    oidc.revoke.mockRejectedValue(new Error('timeout'));
    await expect(sessions().signOut(ID_A)).resolves.toBeInstanceOf(URL);
    await expect(sessions().read(ID_A)).resolves.toEqual({ state: 'signed-out' });
  });

  it.each([undefined, ID_B])('goes to the idp without a session too (%s)', async (id) => {
    await expect(sessions().signOut(id)).resolves.toBeInstanceOf(URL);
  });

  it('SEC-DATA-03: goes to the idp and logs no session ID when the store refuses', async () => {
    await store().create(ID_A, newSession());
    valkey.readOnly = true;
    await expect(sessions().signOut(ID_A)).resolves.toBeInstanceOf(URL);
    await expect(sessions().drop(ID_A)).resolves.toBeUndefined();
    expect(inspect(vi.mocked(console.error).mock.calls, { depth: null })).not.toContain(ID_A);
  });
});
