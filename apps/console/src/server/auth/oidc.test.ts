// SPDX-License-Identifier: Apache-2.0
// The real `openid-client` against an idp that exists only as answers to `fetch`.
import { loadConfigOrThrow, consoleConfig } from '@vrata/config/console';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOidcClient } from './oidc';

const AUTH = 'https://auth.example.com';
const ISSUER = `${AUTH}/realms/system`;
const CONSOLE = 'https://console.example.com';
const upstream = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let claims: Record<string, unknown>;
let token: () => Promise<Response>;

const client = () =>
  createOidcClient(
    loadConfigOrThrow(consoleConfig, {
      env: {
        VRATA_ENV: 'test',
        VRATA_PUBLIC_AUTH_URL: AUTH,
        VRATA_PUBLIC_CONSOLE_URL: CONSOLE,
        VRATA_ADMIN_API_URL: 'http://admin-api:3001',
        VRATA_CONSOLE_CLIENT_SECRET: 'fake-'.repeat(8),
        VRATA_CONSOLE_SESSION_KEY: Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString(
          'base64',
        ),
        VRATA_VALKEY_URL: 'redis://valkey:6379',
        VRATA_VALKEY_USER: 'vrata',
        VRATA_VALKEY_PASSWORD: 'fake-'.repeat(8),
      },
    }),
  );

const session = {
  subject: 'admin-1',
  accessToken: 'fake-access-1',
  accessTokenExpiresAt: 0,
  refreshToken: 'fake-refresh-1',
  createdAt: 0,
};
const tokenRequests = () => upstream.mock.calls.filter(([url]) => url.endsWith('/token')).length;

beforeAll(async () => {
  keys = await generateKeyPair('ES256');
});
beforeEach(() => {
  claims = {};
  token = async () =>
    Response.json({
      access_token: 'fake-access-2',
      refresh_token: 'fake-refresh-2',
      token_type: 'Bearer',
      expires_in: 300,
      id_token: await new SignJWT({ acr: 'vrata:loa:2', ...claims })
        .setProtectedHeader({ alg: 'ES256', kid: 'k' })
        .setIssuer(ISSUER)
        .setAudience('console')
        .setSubject('admin-1')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(keys.privateKey),
    });
  upstream.mockReset().mockImplementation(async (url) => {
    if (url.endsWith('/.well-known/openid-configuration')) {
      return Response.json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/auth`,
        token_endpoint: `${ISSUER}/token`,
        end_session_endpoint: `${ISSUER}/logout`,
        jwks_uri: `${ISSUER}/certs`,
        id_token_signing_alg_values_supported: ['ES256'],
        authorization_response_iss_parameter_supported: true,
      });
    }
    if (url.endsWith('/certs')) {
      return Response.json({ keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'k' }] });
    }
    return token();
  });
  vi.stubGlobal('fetch', (url: string | URL, init?: RequestInit) => upstream(String(url), init));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('signing in', () => {
  const callback = (state: string, iss = ISSUER) =>
    `?${new URLSearchParams({ code: 'c', state, iss }).toString()}`;

  it('SEC-PROT-02: asks with PKCE, state and nonce, and for a second factor', async () => {
    const { url, signIn } = await client().start();
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'console',
      redirect_uri: `${CONSOLE}/auth/callback`,
      code_challenge_method: 'S256',
      state: signIn.state,
      nonce: signIn.nonce,
      acr_values: 'vrata:loa:2',
    });
    expect(url.href).not.toContain(signIn.codeVerifier);
  });

  it('takes a matching answer', async () => {
    const oidc = client();
    const { signIn } = await oidc.start();
    claims = { nonce: signIn.nonce };
    await expect(oidc.finish(callback(signIn.state), signIn)).resolves.toMatchObject({
      subject: 'admin-1',
      accessToken: 'fake-access-2',
      refreshToken: 'fake-refresh-2',
    });
  });

  it.each([
    ['state', callback('other')],
    ['issuer', undefined],
  ])('refuses an answer with the wrong %s before sending the code', async (_, search) => {
    const oidc = client();
    const { signIn } = await oidc.start();
    claims = { nonce: signIn.nonce };
    const query = search ?? callback(signIn.state, `${AUTH}/realms/default`);
    await expect(oidc.finish(query, signIn)).rejects.toThrow();
    expect(tokenRequests()).toBe(0);
  });

  it('refuses an ID token made for another sign-in', async () => {
    const oidc = client();
    const { signIn } = await oidc.start();
    claims = { nonce: 'other' };
    await expect(oidc.finish(callback(signIn.state), signIn)).rejects.toThrow();
  });

  it.each(['vrata:loa:1', undefined])(
    'SEC-AUTH-11: refuses a sign-in without a second factor (acr: %s)',
    async (acr) => {
      const oidc = client();
      const { signIn } = await oidc.start();
      claims = { nonce: signIn.nonce, acr };
      await expect(oidc.finish(callback(signIn.state), signIn)).rejects.toThrow('second factor');
    },
  );
});

describe('SEC-PROT-05: refreshing', () => {
  const networkError = (code: string) =>
    Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error(), { code }) }));

  it('replaces both tokens', async () => {
    const result = await client().refresh(session);
    expect(result).toMatchObject({
      ok: true,
      session: { accessToken: 'fake-access-2', refreshToken: 'fake-refresh-2' },
    });
  });

  it.each<[string, () => Promise<Response>, string]>([
    [
      'refused',
      () => Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 })),
      'failed',
    ],
    ['answered with 502', () => Promise.resolve(new Response('', { status: 502 })), 'failed'],
    ['cut off', () => networkError('ECONNRESET'), 'failed'],
    ['too slow', () => Promise.reject(new DOMException('', 'TimeoutError')), 'failed'],
    ['never connected', () => networkError('ECONNREFUSED'), 'not-sent'],
  ])('a refresh that was %s', async (_, answer, reason) => {
    token = answer;
    await expect(client().refresh(session)).resolves.toEqual({ ok: false, reason });
  });

  it('is not sent while the idp cannot describe itself', async () => {
    upstream.mockReset().mockImplementation(() => networkError('ECONNRESET'));
    await expect(client().refresh(session)).resolves.toEqual({ ok: false, reason: 'not-sent' });
  });
});

it('SEC-SESS-04: the sign-out address names the console and holds no token', async () => {
  const url = await client().endSessionUrl();
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: 'console',
    post_logout_redirect_uri: `${CONSOLE}/`,
  });
});
