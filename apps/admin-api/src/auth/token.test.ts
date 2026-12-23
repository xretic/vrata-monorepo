// SPDX-License-Identifier: Apache-2.0
import { generateSigningKey } from '@vrata/crypto';
import { SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { ADMIN_ID, ISSUER, testKey } from './test-tokens.js';
import { createAdminTokenVerifier } from './token.js';

async function setup(options: { now?: () => Date } = {}) {
  const key = await testKey();
  const loadKeys = vi.fn(() => Promise.resolve([key.publicJwk]));
  const verify = createAdminTokenVerifier({ issuer: ISSUER, loadKeys, ...options });
  return { key, loadKeys, verify };
}

describe('createAdminTokenVerifier', () => {
  it('accepts an admin access token of the system realm and returns its claims', async () => {
    const { key, verify } = await setup();
    expect(await verify(await key.sign())).toEqual({
      ok: true,
      claims: {
        sub: ADMIN_ID,
        clientId: 'console',
        scopes: ['admin'],
        acr: 'vrata:loa:2',
        amr: ['pwd', 'otp'],
      },
    });
  });

  it.each([
    ['another realm', { iss: 'https://auth.example.test/realms/acme' }, {}],
    ['another audience', { aud: 'some-api' }, {}],
    ['an ID token (typ JWT)', {}, { typ: 'JWT' }],
    ['no client_id', { client_id: undefined }, {}],
    ['no scope', { scope: undefined }, {}],
    ['amr that is not a string list', { amr: 'pwd' }, {}],
    ['amr with a non-string item', { amr: ['pwd', 1] }, {}],
  ])('SEC-SESS-04: refuses %s', async (_name, claims, header) => {
    const { key, verify } = await setup();
    expect(await verify(await key.sign(claims, header))).toEqual({ ok: false });
  });

  it('refuses expired tokens, tokens from other keys and alg tricks', async () => {
    const { key, verify } = await setup();
    expect(await verify(await key.sign({ exp: Math.floor(Date.now() / 1000) - 10 }))).toEqual({
      ok: false,
    });
    const stranger = await testKey();
    expect(
      await verify(await stranger.sign({}, { kid: (await key.sign()).length.toString() })),
    ).toEqual({ ok: false });
    // An RS256 key of the same realm is not accepted: admin tokens are ES256 only.
    const rsa = await generateSigningKey('RS256');
    const { importJWK } = await import('jose');
    const rsToken = await new SignJWT({ client_id: 'console', scope: 'admin' })
      .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: rsa.kid })
      .setIssuer(ISSUER)
      .setAudience('vrata-admin-api')
      .setSubject(ADMIN_ID)
      .setJti('j')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(await importJWK({ ...rsa.privateJwk }, 'RS256'));
    const both = createAdminTokenVerifier({
      issuer: ISSUER,
      loadKeys: () => Promise.resolve([key.publicJwk, rsa.publicJwk]),
    });
    expect(await both(rsToken)).toEqual({ ok: false });
    const [head, body] = (await key.sign()).split('.');
    const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url')}.${body ?? ''}.`;
    expect(await verify(unsigned)).toEqual({ ok: false });
    expect(await verify(`${head ?? ''}.${body ?? ''}.AAAA`)).toEqual({ ok: false });
    for (const garbage of ['', 'x', 'a.b.c', 'x'.repeat(8_193)]) {
      expect(await verify(garbage)).toEqual({ ok: false });
    }
  });

  it('caches keys, reloads after the cache time and, once per cooldown, for an unknown kid', async () => {
    let now = new Date('2026-12-16T10:00:00Z');
    const { key, loadKeys, verify } = await setup({ now: () => now });
    const token = await key.sign({ iat: now.getTime() / 1000, exp: now.getTime() / 1000 + 3_600 });
    await verify(token);
    await verify(token);
    expect(loadKeys).toHaveBeenCalledTimes(1);

    // A key the verifier has not seen: one reload, then refusals without reloading.
    const rotated = await testKey();
    const fresh = await rotated.sign({
      iat: now.getTime() / 1000,
      exp: now.getTime() / 1000 + 3_600,
    });
    now = new Date(now.getTime() + 31_000);
    expect(await verify(fresh)).toEqual({ ok: false });
    expect(await verify(fresh)).toEqual({ ok: false });
    expect(loadKeys).toHaveBeenCalledTimes(2);

    // After a rotation the new key is found on the next allowed reload.
    loadKeys.mockImplementation(() => Promise.resolve([key.publicJwk, rotated.publicJwk]));
    now = new Date(now.getTime() + 31_000);
    expect((await verify(fresh)).ok).toBe(true);
    expect(loadKeys).toHaveBeenCalledTimes(3);
    now = new Date(now.getTime() + 61_000);
    await verify(token);
    expect(loadKeys).toHaveBeenCalledTimes(4);
  });

  it('A21: refuses a revoked key once the cache time is over, whoever keeps asking', async () => {
    let now = new Date('2026-12-16T10:00:00Z');
    const { key, loadKeys, verify } = await setup({ now: () => now });
    const token = await key.sign({ iat: now.getTime() / 1000, exp: now.getTime() / 1000 + 3_600 });
    expect((await verify(token)).ok).toBe(true);
    loadKeys.mockImplementation(() => Promise.resolve([]));
    for (let second = 10; second < 60; second += 10) {
      now = new Date(now.getTime() + 10_000);
      await verify(token);
    }
    now = new Date(now.getTime() + 10_000);
    expect(await verify(token)).toEqual({ ok: false });
  });

  it('lets infrastructure errors through instead of answering 401', async () => {
    const { key } = await setup();
    const verify = createAdminTokenVerifier({
      issuer: ISSUER,
      loadKeys: () => Promise.reject(new Error('database down')),
    });
    await expect(verify(await key.sign())).rejects.toThrow('database down');
  });
});
