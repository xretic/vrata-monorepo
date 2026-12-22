// SPDX-License-Identifier: Apache-2.0
// B1.7 acceptance: the realm provider as mounted on the public listener.

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { logoutRedirect, parseLogoutFragment } from '@vrata/contracts/links';
import { createLogger } from '@vrata/logger';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import {
  ADMIN_API_RESOURCE,
  SIGNING_ALG_ALLOW_LIST,
  type SignedOut,
  type TokenReuse,
} from './configuration.js';
import { createProviderRegistry } from './registry.js';
import {
  ACCOUNT,
  API_SECRET,
  POST_LOGOUT_URI,
  PUBLIC_AUTH_URL,
  REDIRECT_URI,
  testRealmProvider,
} from './test-support.js';
import type { AccountView } from './accounts.js';
import type { RealmProvider } from './registry.js';

const ISSUER = `${PUBLIC_AUTH_URL}/realms/acme`;
const AUTH = '/realms/acme/protocol/openid-connect/auth';
// RFC 7636 appendix B example pair.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

let apps: IdpApps;
let app: NestFastifyApplication;
let realmProvider: RealmProvider;
let systemProvider: RealmProvider;
const reuses: TokenReuse[] = [];
const signOuts: SignedOut[] = [];
const failed = vi.fn();
let failAudit = false;
/** ACCOUNT as the acme realm's database has it; undefined = disabled. */
let account: AccountView | undefined = ACCOUNT;
/** A second user of the acme realm, while a test needs one. */
let other: AccountView | undefined;
/** Log lines of the public listener. */
const logged: string[] = [];

beforeAll(async () => {
  // RSA-3072 key generation takes a moment.
  const events = {
    signedOut: (event: SignedOut) => {
      if (failAudit) return Promise.reject(new Error('audit store down'));
      signOuts.push(event);
      return Promise.resolve();
    },
    tokenReuse: (event: TokenReuse) => {
      if (failAudit) return Promise.reject(new Error('audit store down'));
      reuses.push(event);
      return Promise.resolve();
    },
    failed,
  };
  [realmProvider, systemProvider] = await Promise.all([
    testRealmProvider('acme', events, undefined, (sub) =>
      sub === ACCOUNT.id ? account : sub === other?.id ? other : undefined,
    ),
    testRealmProvider('system'),
  ]);
  const registry = createProviderRegistry({
    load: (realm) =>
      Promise.resolve(
        realm === 'acme' ? realmProvider : realm === 'system' ? systemProvider : undefined,
      ),
  });
  const logger = createLogger({
    service: 'idp-test',
    level: 'info',
    destination: new Writable({
      write: (chunk: Buffer, _e, done) => {
        logged.push(chunk.toString('utf8'));
        done();
      },
    }),
  });
  apps = await createIdpApps(
    { trustedProxyCidrs: [] },
    logger,
    { extensions: [] },
    { registry, publicAuthUrl: PUBLIC_AUTH_URL },
  );
  app = apps.publicApp;
}, 30_000);

afterAll(async () => {
  await apps.close();
});

function authorize(params: Record<string, string>) {
  const query = new URLSearchParams({
    client_id: 'demo',
    redirect_uri: REDIRECT_URI,
    scope: 'openid',
    state: 'state-1',
    ...params,
  });
  return app.inject({ method: 'GET', url: `${AUTH}?${query.toString()}` });
}

function redirectParams(location: string | undefined): URLSearchParams {
  expect(location).toBeDefined();
  const url = new URL(location ?? '');
  expect(`${url.origin}${url.pathname}`).toBe(REDIRECT_URI);
  return new URLSearchParams(url.search || url.hash.slice(1));
}

describe('discovery', () => {
  it('SEC-PROT-09: issuer and endpoints stay constant when Host and forwarded headers change', async () => {
    const honest = await app.inject({
      method: 'GET',
      url: '/realms/acme/.well-known/openid-configuration',
    });
    const forged = await app.inject({
      method: 'GET',
      url: '/realms/acme/.well-known/openid-configuration',
      headers: {
        host: 'evil.example',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-proto': 'http',
        forwarded: 'host=evil.example;proto=http',
      },
    });
    expect(honest.statusCode).toBe(200);
    expect(forged.json()).toEqual(honest.json());
    const discovery = honest.json<Record<string, unknown>>();
    expect(discovery['issuer']).toBe(ISSUER);
    for (const [name, value] of Object.entries(discovery)) {
      if (name.endsWith('_endpoint') || name === 'jwks_uri') {
        expect(value, name).toMatch(new RegExp(`^${ISSUER}/protocol/openid-connect/`));
      }
    }
    expect(JSON.stringify(discovery)).not.toContain('evil.example');
  });

  // GHSA-hmmp-q352-cg4j: koa builds ctx.href from an unchecked Host header, so these values
  // would move the authority to evil.example. mount.ts replaces the header before koa reads it.
  it.each(['/', '?', '#', '\\'])(
    'SEC-PROT-09: a Host with "%s" does not reach generated URLs',
    async (separator) => {
      const host = `evil.example${separator}${new URL(PUBLIC_AUTH_URL).host}`;
      const headers = { host, 'x-forwarded-host': host };
      const url = '/realms/acme/.well-known/openid-configuration';
      const honest = await app.inject({ method: 'GET', url });
      const forged = await app.inject({ method: 'GET', url, headers });
      expect(honest.statusCode).toBe(200);
      expect(forged.json()).toEqual(honest.json());
    },
  );

  it('SEC-PROT-01/02/10: only code, only S256, no registration, Keycloak paths', async () => {
    const discovery = (
      await app.inject({ method: 'GET', url: '/realms/acme/.well-known/openid-configuration' })
    ).json<Record<string, unknown>>();
    expect(discovery['response_types_supported']).toEqual(['code']);
    expect(discovery['code_challenge_methods_supported']).toEqual(['S256']);
    expect(discovery).not.toHaveProperty('registration_endpoint');
    expect(discovery['authorization_response_iss_parameter_supported']).toBe(true);
    expect(discovery['grant_types_supported']).not.toContain('implicit');
    expect(discovery['token_endpoint_auth_methods_supported']).not.toContain('client_secret_jwt');
    expect(discovery).toMatchObject({
      authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`,
      token_endpoint: `${ISSUER}/protocol/openid-connect/token`,
      userinfo_endpoint: `${ISSUER}/protocol/openid-connect/userinfo`,
      jwks_uri: `${ISSUER}/protocol/openid-connect/certs`,
      end_session_endpoint: `${ISSUER}/protocol/openid-connect/logout`,
      revocation_endpoint: `${ISSUER}/protocol/openid-connect/revoke`,
      introspection_endpoint: `${ISSUER}/protocol/openid-connect/token/introspect`,
    });
  });

  it('SEC-PROT-08: advertised and published algorithms are on the allow-list', async () => {
    const discovery = (
      await app.inject({ method: 'GET', url: '/realms/acme/.well-known/openid-configuration' })
    ).json<Record<string, unknown>>();
    for (const [name, value] of Object.entries(discovery)) {
      if (name.endsWith('signing_alg_values_supported')) {
        for (const alg of value as string[]) expect(SIGNING_ALG_ALLOW_LIST, name).toContain(alg);
      }
    }
    const jwks = (
      await app.inject({ method: 'GET', url: '/realms/acme/protocol/openid-connect/certs' })
    ).json<{
      keys: Record<string, string>[];
    }>();
    expect(jwks.keys.map((key) => key['alg']).sort()).toEqual(['ES256', 'RS256']);
    for (const key of jwks.keys) {
      expect(SIGNING_ALG_ALLOW_LIST).toContain(key['alg']);
      expect(key).not.toHaveProperty('d');
    }
  });
});

describe('authorization endpoint', () => {
  it.each(['token', 'id_token', 'code id_token', 'code token', 'code id_token token', 'none'])(
    'SEC-PROT-01: response_type=%s is rejected',
    async (responseType) => {
      const response = await authorize({
        response_type: responseType,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        nonce: 'n-1',
      });
      expect(response.statusCode).toBeLessThan(500);
      const body = response.body;
      expect(body).not.toContain('access_token');
      expect(body).not.toContain('id_token=');
      if (response.headers.location !== undefined) {
        const params = redirectParams(response.headers.location);
        expect(params.get('error')).toBe('unsupported_response_type');
        expect(params.has('access_token')).toBe(false);
        expect(params.has('id_token')).toBe(false);
        expect(params.has('code')).toBe(false);
      } else {
        expect(body).toContain('unsupported_response_type');
      }
    },
  );

  it('SEC-PROT-02/07: a request without PKCE is refused, and the error response carries iss', async () => {
    const response = await authorize({ response_type: 'code' });
    expect(response.statusCode).toBe(303);
    const params = redirectParams(response.headers.location);
    expect(params.get('error')).toBe('invalid_request');
    expect(params.get('error_description')).toMatch(/PKCE/);
    expect(params.get('iss')).toBe(ISSUER);
    expect(params.get('state')).toBe('state-1');
    expect(params.has('code')).toBe(false);
  });

  it('SEC-PROT-02: the plain PKCE method is refused', async () => {
    const response = await authorize({
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'plain',
    });
    const params = redirectParams(response.headers.location);
    expect(params.get('error')).toBe('invalid_request');
    expect(params.has('code')).toBe(false);
  });

  it('SEC-PROT-03: an unregistered redirect_uri never receives a redirect', async () => {
    const response = await authorize({
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      redirect_uri: `${REDIRECT_URI}/../evil`,
    });
    expect(response.headers.location).toBeUndefined();
    expect(response.statusCode).toBe(400);
  });

  it('SEC-SESS-01: a valid request goes to the login app with realm-scoped, secure cookies', async () => {
    const response = await authorize({
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
    });
    expect(response.statusCode).toBe(303);
    const location = response.headers.location ?? '';
    const uid = /^\/realms\/acme\/interaction\/([\w-]+)$/.exec(location)?.[1];
    expect(uid, location).toBeDefined();
    const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
    const byName = new Map(
      cookies.map((cookie) => [cookie.slice(0, cookie.indexOf('=')), cookie.toLowerCase()]),
    );
    expect([...byName.keys()].sort()).toEqual(
      [
        'vrata-acme-interaction',
        'vrata-acme-interaction.sig',
        'vrata-acme-resume',
        'vrata-acme-resume.sig',
      ].sort(),
    );
    expect(byName.get('vrata-acme-interaction')).toContain(
      `path=/realms/acme/interaction/${String(uid).toLowerCase()}`,
    );
    expect(byName.get('vrata-acme-resume')).toContain(
      `path=/realms/acme/protocol/openid-connect/auth/${String(uid).toLowerCase()}`,
    );
    for (const cookie of byName.values()) {
      expect(cookie).toContain('secure');
      expect(cookie).toContain('httponly');
      expect(cookie).toContain('samesite=lax');
      expect(cookie).not.toContain('domain=');
    }
  });
});

describe('errors and routing', () => {
  it('renders errors without scripts, external resources or echoed input', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `${AUTH}?client_id=${encodeURIComponent('<script>alert(1)</script>')}&response_type=code`,
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.body).not.toMatch(/<script|https?:\/\/|alert/);
    expect(response.body).toContain('<code>invalid_client</code>');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each([
    '/realms/nobody/.well-known/openid-configuration',
    '/realms/NOT_A_SLUG/.well-known/openid-configuration',
    '/realms/acme/interaction/abc/api/login',
    '/realms/acme/broker/google/endpoint',
    '/realms/acme',
  ])('leaves %s to Nest (404)', async (url) => {
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });

  it('SEC-PROT-10: there is no registration endpoint', async () => {
    const response = await app.inject({ method: 'POST', url: '/realms/acme/reg', payload: {} });
    expect(response.statusCode).toBe(404);
  });
});

function cookieHeader(setCookie: string | string[] | undefined): string {
  return ([] as string[])
    .concat(setCookie ?? [])
    .map((cookie) => cookie.slice(0, cookie.indexOf(';')))
    .join('; ');
}

interface SignInOptions {
  readonly realm?: string;
  readonly extra?: Record<string, string>;
  /** Records consent for these OIDC scopes (and resource scopes) in the same interaction. */
  readonly consent?: {
    readonly scope: string;
    readonly resource?: { readonly indicator: string; readonly scope: string };
  };
}

/** Starts an authorization request, completes login for ACCOUNT and resumes it. */
async function signIn(clientId: string, scope: string, options: SignInOptions = {}) {
  const realm = options.realm ?? 'acme';
  const provider = realm === 'system' ? systemProvider.provider : realmProvider.provider;
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope,
    state: 'state-1',
    response_type: 'code',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    ...options.extra,
  });
  const start = await app.inject({
    method: 'GET',
    url: `/realms/${realm}/protocol/openid-connect/auth?${query.toString()}`,
  });
  const uid = /\/interaction\/([\w-]+)$/.exec(start.headers.location ?? '')?.[1] ?? '';
  const interaction = await provider.Interaction.find(uid);
  if (interaction === undefined) throw new Error('no interaction');
  // What the interaction API (B1.11) records after a successful password check.
  interaction.result = {
    login: {
      accountId: ACCOUNT.id,
      // The system realm requires the second factor (B1.16); acme does not.
      ...(realm === 'system' ? { amr: ['pwd', 'otp'], acr: 'vrata:loa:2' } : {}),
    },
  };
  if (options.consent !== undefined) {
    const grant = new provider.Grant({ clientId, accountId: ACCOUNT.id });
    grant.addOIDCScope(options.consent.scope);
    if (options.consent.resource !== undefined) {
      grant.addResourceScope(options.consent.resource.indicator, options.consent.resource.scope);
    }
    interaction.result = { ...interaction.result, consent: { grantId: await grant.save() } };
  }
  await interaction.save(interaction.exp - Math.floor(Date.now() / 1000));
  return app.inject({
    method: 'GET',
    url: `/realms/${realm}/protocol/openid-connect/auth/${uid}`,
    headers: { cookie: cookieHeader(start.headers['set-cookie']) },
  });
}

function tokenRequest(params: Record<string, string>, realm = 'acme') {
  return app.inject({
    method: 'POST',
    url: `/realms/${realm}/protocol/openid-connect/token`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(params).toString(),
  });
}

function tokens(
  code: string,
  clientId = 'web',
  extra: Record<string, string> = {},
  realm = 'acme',
) {
  return tokenRequest(
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: VERIFIER,
      ...extra,
    },
    realm,
  );
}

function refresh(refreshToken: string) {
  return tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: 'web',
  });
}

function userinfo(accessToken: string) {
  return app.inject({
    method: 'GET',
    url: '/realms/acme/protocol/openid-connect/userinfo',
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

function decodeJwt(jwt: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
} {
  const [header = '', payload = ''] = jwt.split('.');
  const parse = (part: string) =>
    JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>;
  return { header: parse(header), payload: parse(payload) };
}

describe('code flow with clients and accounts (B1.9)', () => {
  it.each([
    ['openid', { sub: ACCOUNT.id }],
    ['openid email', { sub: ACCOUNT.id, email: ACCOUNT.email, email_verified: true }],
    ['openid profile', { sub: ACCOUNT.id, name: 'Ada' }],
    [
      'openid profile email',
      { sub: ACCOUNT.id, name: 'Ada', email: ACCOUNT.email, email_verified: true },
    ],
  ])(
    'a first-party client skips consent; scope "%s" releases exactly its claims',
    async (scope, claims) => {
      const resumed = await signIn('web', scope);
      expect(resumed.statusCode).toBe(303);
      const params = redirectParams(resumed.headers.location);
      expect(params.get('iss')).toBe(ISSUER);
      const code = params.get('code') ?? '';
      expect(code).not.toBe('');

      const tokenResponse = await tokens(code);
      expect(tokenResponse.statusCode).toBe(200);
      const body = tokenResponse.json<{
        access_token: string;
        id_token: string;
        token_type: string;
      }>();
      const idToken = JSON.parse(
        Buffer.from(body.id_token.split('.')[1] ?? '', 'base64url').toString(),
      ) as Record<string, unknown>;
      expect(idToken).toMatchObject({ iss: ISSUER, aud: 'web', sub: ACCOUNT.id });

      const userinfo = await app.inject({
        method: 'GET',
        url: '/realms/acme/protocol/openid-connect/userinfo',
        headers: { authorization: `Bearer ${body.access_token}` },
      });
      expect(userinfo.statusCode).toBe(200);
      expect(userinfo.json()).toEqual(claims);
    },
  );

  describe('with an existing session', () => {
    /** Signs in to `web` with the scope and returns what a browser holds afterwards. */
    async function session(scope: string) {
      const resumed = await signIn('web', scope);
      expect(redirectParams(resumed.headers.location).get('code')).toEqual(expect.any(String));
      const cookie = cookieHeader(resumed.headers['set-cookie']);
      const id = /vrata-acme-session=([^;]+)/.exec(cookie)?.[1] ?? '';
      const stored = await realmProvider.provider.Session.find(id);
      if (stored === undefined) throw new Error('no session');
      return { cookie, stored };
    }
    const again = (
      cookie: string,
      scope: string,
      clientId = 'web',
      extra: Record<string, string> = {},
    ) => {
      const query = new URLSearchParams({
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        scope,
        response_type: 'code',
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        ...extra,
      });
      return app.inject({
        method: 'GET',
        url: `${AUTH}?${query.toString()}`,
        headers: { cookie },
      });
    };
    const LOGIN_APP = /^\/realms\/acme\/interaction\/[\w-]+$/;

    it('a first-party client that asks for more scopes is not sent to the consent screen', async () => {
      const { cookie } = await session('openid');
      const response = await again(cookie, 'openid email');
      const code = redirectParams(response.headers.location).get('code') ?? '';
      const { access_token: token } = (await tokens(code)).json<{ access_token: string }>();
      expect((await userinfo(token)).json()).toMatchObject({ email: ACCOUNT.email });
    });

    it('nor one whose grant was revoked in the meantime', async () => {
      const { cookie, stored } = await session('openid');
      const grantId = stored.grantIdFor('web') ?? '';
      await (await realmProvider.provider.Grant.find(grantId))?.destroy();
      const response = await again(cookie, 'openid');
      expect(redirectParams(response.headers.location).get('code')).toEqual(expect.any(String));
    });

    it('SEC-SESS-01: the session cookie is pinned to the host and hidden from scripts', async () => {
      const resumed = await signIn('web', 'openid');
      const cookie = ([] as string[])
        .concat(resumed.headers['set-cookie'] ?? [])
        .find((value) => value.startsWith('__Host-vrata-acme-session='));
      const attributes = (cookie ?? '').toLowerCase().split('; ').slice(1);
      expect(attributes).toEqual(
        expect.arrayContaining(['path=/', 'secure', 'httponly', 'samesite=lax']),
      );
      expect(cookie).not.toMatch(/domain=/i);
    });

    it('SEC-SESS-02: signing in again gives the session a new identifier; the old one is void', async () => {
      const { cookie, stored } = await session('openid');
      const start = await again(cookie, 'openid', 'web', { prompt: 'login' });
      const uid = /\/interaction\/([\w-]+)$/.exec(start.headers.location ?? '')?.[1] ?? '';
      const interaction = await realmProvider.provider.Interaction.find(uid);
      if (interaction === undefined) throw new Error('no interaction');
      interaction.result = { login: { accountId: ACCOUNT.id } };
      await interaction.save(600);
      // The first sign-in also left cookies that it cleared: a browser sends only the live ones.
      const live = cookieHeader(start.headers['set-cookie'])
        .split('; ')
        .filter((value) => !value.includes('-session'))
        .concat(cookie.split('; ').filter((value) => value.includes('-session')));
      const resumed = await app.inject({
        method: 'GET',
        url: `${AUTH}/${uid}`,
        headers: { cookie: live.join('; ') },
      });
      expect(resumed.headers.location).toContain('code=');
      const fresh = /vrata-acme-session=([^;]+)/.exec(
        cookieHeader(resumed.headers['set-cookie']),
      )?.[1];
      expect(fresh).toEqual(expect.any(String));
      expect(fresh).not.toBe(stored.jti);
      expect(await realmProvider.provider.Session.find(stored.jti)).toBeUndefined();
      expect((await again(cookie, 'openid')).headers.location).toMatch(LOGIN_APP);
    });

    it('a third-party client still is', async () => {
      const { cookie } = await session('openid');
      expect((await again(cookie, 'openid', 'demo')).headers.location).toMatch(LOGIN_APP);
    });

    // offline_access needs prompt=consent: the console could otherwise get no refresh token.
    it('a first-party client gets a refresh token with prompt=consent and no consent screen', async () => {
      const { cookie } = await session('openid');
      const scope = 'openid offline_access';
      const response = await again(cookie, scope, 'web', { prompt: 'consent' });
      const code = redirectParams(response.headers.location).get('code') ?? '';
      const issued = (await tokens(code)).json<{ refresh_token: string }>();
      expect((await refresh(issued.refresh_token)).statusCode).toBe(200);
      // Without the prompt oidc-provider drops the scope, as OpenID Connect asks.
      const silent = await again(cookie, scope);
      const plain = redirectParams(silent.headers.location).get('code') ?? '';
      expect((await tokens(plain)).json()).not.toHaveProperty('refresh_token');
    });

    it('prompt=consent still asks for a third-party client, though it has consent already', async () => {
      const resumed = await signIn('demo', 'openid', { consent: { scope: 'openid' } });
      expect(resumed.headers.location).toContain('code=');
      const cookie = cookieHeader(resumed.headers['set-cookie']);
      expect((await again(cookie, 'openid', 'demo')).headers.location).toContain('code=');
      const asked = await again(cookie, 'openid', 'demo', { prompt: 'consent' });
      expect(asked.headers.location).toMatch(LOGIN_APP);
    });

    it('SEC-SESS-05: past the absolute limit it asks for a new sign-in, however active', async () => {
      const { cookie, stored } = await session('openid');
      const day = 24 * 3_600;
      const now = Math.floor(Date.now() / 1000);
      stored.loginTs = now - 14 * day + 60;
      await stored.persist();
      expect((await again(cookie, 'openid')).headers.location).toMatch(/[?&]code=/);
      stored.loginTs = now - 14 * day;
      await stored.persist();
      expect((await again(cookie, 'openid')).headers.location).toMatch(LOGIN_APP);
      const silent = await again(cookie, 'openid', 'web', { prompt: 'none' });
      expect(redirectParams(silent.headers.location).get('error')).toBe('login_required');
    });
  });

  describe('SEC-AUTH-07: a sign-in made before the sessions were revoked', () => {
    const seconds = () => Math.floor(Date.now() / 1000);
    afterEach(() => {
      account = ACCOUNT;
    });
    const auth = (cookie: string, extra: Record<string, string> = {}) =>
      app.inject({
        method: 'GET',
        url: `${AUTH}?${new URLSearchParams({
          client_id: 'web',
          redirect_uri: REDIRECT_URI,
          scope: 'openid',
          response_type: 'code',
          code_challenge: CHALLENGE,
          code_challenge_method: 'S256',
          ...extra,
        }).toString()}`,
        headers: { cookie },
      });

    // The records are all still there: what a request in flight leaves behind when it saves its
    // session or token after the revocation deleted them.
    it('is asked to sign in again, though its session record exists', async () => {
      const cookie = cookieHeader((await signIn('web', 'openid')).headers['set-cookie']);
      expect((await auth(cookie)).headers.location).toContain('code=');
      account = { ...ACCOUNT, sessionsRevokedAt: new Date() };
      expect((await auth(cookie)).headers.location).toMatch(/^\/realms\/acme\/interaction\//);
      const silent = await auth(cookie, { prompt: 'none' });
      expect(redirectParams(silent.headers.location).get('error')).toBe('login_required');
      // Revoked before this sign-in: no effect.
      account = { ...ACCOUNT, sessionsRevokedAt: new Date((seconds() - 60) * 1000) };
      expect((await auth(cookie)).headers.location).toContain('code=');
    });

    it('cannot redeem its authorization code or refresh token', async () => {
      const code = redirectParams((await signIn('web', 'openid')).headers.location).get('code');
      const resumed = await signIn('web', 'openid offline_access', {
        extra: { prompt: 'consent' },
        consent: { scope: 'openid offline_access' },
      });
      const offline = redirectParams(resumed.headers.location).get('code') ?? '';
      const { refresh_token: refreshToken } = (await tokens(offline)).json<{
        refresh_token: string;
      }>();
      account = { ...ACCOUNT, sessionsRevokedAt: new Date() };
      for (const response of [await tokens(code ?? ''), await refresh(refreshToken)]) {
        expect(response.statusCode).toBe(400);
        expect(response.json()).toMatchObject({ error: 'invalid_grant' });
      }
    });

    it('a disabled account with a session left goes to sign-in, not to a server error', async () => {
      const cookie = cookieHeader((await signIn('web', 'openid')).headers['set-cookie']);
      account = undefined;
      const response = await auth(cookie);
      expect(response.statusCode).toBe(303);
      expect(response.headers.location).toMatch(/^\/realms\/acme\/interaction\//);
      expect(failed).not.toHaveBeenCalled();
    });
  });

  describe('sign-out through the login app (fetch, no HTML form)', () => {
    const LOGOUT = '/realms/acme/protocol/openid-connect/logout';
    const OTHER = { ...ACCOUNT, id: '6f1c2b4e-0d6a-4f7e-9a51-3c2d1e0f4a5c' };

    /** The page the browser was sent to, as the login app reads it. */
    function page(location: string | undefined) {
      const url = new URL(location ?? '', PUBLIC_AUTH_URL);
      expect(`${url.origin}${url.pathname}${url.search}`).toBe(`${ISSUER}/account/logout`);
      const parameters = parseLogoutFragment(url.hash);
      if (parameters === undefined) throw new Error('no parameters');
      return parameters;
    }
    /** What the page's fetch sends. */
    const confirm = (
      cookie: string,
      form: Record<string, string>,
      headers: Record<string, string> = { origin: PUBLIC_AUTH_URL },
    ) =>
      app.inject({
        method: 'POST',
        url: `${LOGOUT}/confirm`,
        headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers },
        payload: new URLSearchParams(form).toString(),
      });
    async function signedIn() {
      const cookie = cookieHeader((await signIn('web', 'openid')).headers['set-cookie']);
      const id = /vrata-acme-session=([^;]+)/.exec(cookie)?.[1] ?? '';
      return { cookie, session: () => realmProvider.provider.Session.find(id) };
    }
    const RP_LOGOUT = `${LOGOUT}?${new URLSearchParams({
      client_id: 'web',
      post_logout_redirect_uri: POST_LOGOUT_URI,
      state: 'bye-1',
    }).toString()}`;

    it('asks the signed-in user, then answers where to go: the registered address', async () => {
      const { cookie, session } = await signedIn();
      const ask = await app.inject({ method: 'GET', url: RP_LOGOUT, headers: { cookie } });
      expect(ask.statusCode).toBe(303);
      expect(ask.body).not.toMatch(/<form|<script|googleapis/);
      const { xsrf, confirm: question } = page(ask.headers.location);
      expect(question).toBe(true);
      expect(await session()).toBeDefined();

      const done = await confirm(cookie, { xsrf, logout: 'yes' });
      expect(done.statusCode).toBe(200);
      expect(done.headers.location).toBeUndefined();
      expect(logoutRedirect.parse(done.json())).toEqual({
        redirectTo: `${POST_LOGOUT_URI}?state=bye-1`,
      });
      expect(await session()).toBeUndefined();
    });

    it('SEC-DATA-05: records who signed out, and that staying signed in is no sign-out', async () => {
      const { cookie, session } = await signedIn();
      const start = async () =>
        page(
          (await app.inject({ method: 'GET', url: RP_LOGOUT, headers: { cookie } })).headers
            .location,
        ).xsrf;
      signOuts.length = 0;
      const { xsrf } = page(
        (await app.inject({ method: 'GET', url: RP_LOGOUT, headers: { cookie } })).headers.location,
      );
      const headers = { origin: PUBLIC_AUTH_URL, 'user-agent': 'Browser/1' };
      expect((await confirm(cookie, { xsrf, logout: 'yes' }, headers)).statusCode).toBe(200);
      expect(await session()).toBeUndefined();
      expect(signOuts).toEqual([
        { accountId: ACCOUNT.id, clientId: 'web', ip: '127.0.0.1', userAgent: 'Browser/1' },
      ]);

      // Nobody is signed in now: finishing the same page again records nothing.
      const anonymous = await start();
      await confirm(cookie, { xsrf: anonymous, logout: 'yes' });
      const again = await signedIn();
      const stay = await app.inject({
        method: 'GET',
        url: RP_LOGOUT,
        headers: { cookie: again.cookie },
      });
      await confirm(again.cookie, { xsrf: page(stay.headers.location).xsrf });
      expect(signOuts).toHaveLength(1);
    });

    it('signs the user out although the audit store is down, and reports it', async () => {
      const { cookie, session } = await signedIn();
      const ask = await app.inject({ method: 'GET', url: RP_LOGOUT, headers: { cookie } });
      failed.mockClear();
      failAudit = true;
      try {
        const { xsrf } = page(ask.headers.location);
        expect((await confirm(cookie, { xsrf, logout: 'yes' })).statusCode).toBe(200);
      } finally {
        failAudit = false;
      }
      expect(await session()).toBeUndefined();
      expect(failed).toHaveBeenCalledWith(new Error('audit store down'));
      failed.mockClear();
    });

    it('does not ask when nobody is signed in', async () => {
      const ask = await app.inject({ method: 'GET', url: RP_LOGOUT });
      const { xsrf, confirm: question } = page(ask.headers.location);
      expect(question).toBe(false);
      const done = await confirm(cookieHeader(ask.headers['set-cookie']), { xsrf, logout: 'yes' });
      expect(done.json()).toEqual({ redirectTo: `${POST_LOGOUT_URI}?state=bye-1` });
    });

    it('ends on the idp without an address, on a page without external resources', async () => {
      const { cookie } = await signedIn();
      const ask = await app.inject({ method: 'GET', url: LOGOUT, headers: { cookie } });
      const { xsrf } = page(ask.headers.location);
      const { redirectTo } = (await confirm(cookie, { xsrf, logout: 'yes' })).json<{
        redirectTo: string;
      }>();
      expect(redirectTo).toBe(`${ISSUER}/protocol/openid-connect/logout/success`);
      const done = await app.inject({ method: 'GET', url: new URL(redirectTo).pathname });
      expect(done.statusCode).toBe(200);
      // "No" leads here as well: the page must not say that the user is signed out.
      expect(done.body).toContain('Your choice was saved');
      expect(done.body).not.toMatch(/<script|<style|@import|https?:/);
    });

    it('signing in as another user signs the first one out, then goes on', async () => {
      other = OTHER;
      try {
        const first = await signedIn();
        const query = new URLSearchParams({
          client_id: 'web',
          redirect_uri: REDIRECT_URI,
          scope: 'openid',
          response_type: 'code',
          code_challenge: CHALLENGE,
          code_challenge_method: 'S256',
          prompt: 'login',
        });
        const start = await app.inject({
          method: 'GET',
          url: `${AUTH}?${query.toString()}`,
          headers: { cookie: first.cookie },
        });
        const uid = /\/interaction\/([\w-]+)$/.exec(start.headers.location ?? '')?.[1] ?? '';
        const interaction = await realmProvider.provider.Interaction.find(uid);
        if (interaction === undefined) throw new Error('no interaction');
        interaction.result = { login: { accountId: OTHER.id } };
        await interaction.save(600);
        const own = cookieHeader(start.headers['set-cookie'])
          .split('; ')
          .filter((cookie) => !cookie.includes('-session'));
        const resume = (cookie: string) =>
          app.inject({ method: 'GET', url: `${AUTH}/${uid}`, headers: { cookie } });

        const session = cookieHeader(start.headers['set-cookie']).includes('-session')
          ? cookieHeader(start.headers['set-cookie'])
          : [first.cookie, ...own].join('; ');
        const switched = await resume(session);
        const { xsrf, confirm: question } = page(switched.headers.location);
        expect(question).toBe(false);
        const { redirectTo } = (await confirm(session, { xsrf, logout: 'yes' })).json<{
          redirectTo: string;
        }>();
        expect(redirectTo).toBe(`${PUBLIC_AUTH_URL}${AUTH}/${uid}`);
        expect((await resume(own.join('; '))).headers.location).toContain('code=');
      } finally {
        other = undefined;
      }
    });

    it('SEC-SESS-03: another origin or a wrong secret signs nobody out', async () => {
      const { cookie, session } = await signedIn();
      const ask = await app.inject({ method: 'GET', url: RP_LOGOUT, headers: { cookie } });
      const { xsrf } = page(ask.headers.location);
      for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, {}]) {
        const refused = await confirm(cookie, { xsrf, logout: 'yes' }, headers);
        expect(refused.statusCode).toBe(403);
      }
      const wrong = await confirm(cookie, { xsrf: '0'.repeat(48), logout: 'yes' });
      expect(wrong.statusCode).toBe(400);
      expect(wrong.json()).toMatchObject({ error: 'invalid_request' });
      expect(await session()).toBeDefined();
    });

    it('SEC-PROT-03: an unregistered address is refused before anything happens', async () => {
      const { cookie, session } = await signedIn();
      const url = `${LOGOUT}?${new URLSearchParams({
        client_id: 'web',
        post_logout_redirect_uri: `${POST_LOGOUT_URI}/evil`,
      }).toString()}`;
      const response = await app.inject({ method: 'GET', url, headers: { cookie } });
      expect(response.statusCode).toBe(400);
      expect(response.headers.location).toBeUndefined();
      expect(await session()).toBeDefined();
    });
  });

  it('SEC-DATA-03: logs protocol requests by route, without parameters or IDs', async () => {
    logged.length = 0;
    const resumed = await signIn('web', 'openid');
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    await tokens(code);
    await app.inject({ method: 'GET', url: '/realms/acme/protocol/openid-connect/made-up' });
    await vi.waitFor(() => {
      const routes = logged.map((line) => (JSON.parse(line) as { route?: string }).route);
      expect(routes).toEqual([
        '/realms/:realm/protocol/openid-connect/auth',
        '/realms/:realm/protocol/openid-connect/auth/:uid',
        '/realms/:realm/protocol/openid-connect/token',
        '(unmatched)',
      ]);
    });
    expect(logged.join('')).not.toContain(code);
    expect(logged.join('')).not.toContain('made-up');
  });

  it('reports the cause of a server_error, which the client never sees', async () => {
    failed.mockClear();
    const cause = new Error('connection lost');
    const find = vi.spyOn(realmProvider.provider.AuthorizationCode, 'find');
    find.mockRejectedValueOnce(cause);
    const response = await tokens('any-code');
    find.mockRestore();
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('connection lost');
    expect(failed).toHaveBeenCalledWith(cause);
    failed.mockClear();
  });

  it('a third-party client goes back to the login app for consent and gets no code', async () => {
    const resumed = await signIn('demo', 'openid email');
    expect(resumed.statusCode).toBe(303);
    expect(resumed.headers.location).toMatch(/^\/realms\/acme\/interaction\/[\w-]+$/);
    expect(resumed.headers.location).not.toContain('code=');
  });

  it('SEC-PROT-04: a reused authorization code fails, revokes its tokens and is audited', async () => {
    reuses.length = 0;
    const resumed = await signIn('web', 'openid');
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    const first = await tokens(code);
    expect(first.statusCode).toBe(200);
    const { access_token: accessToken } = first.json<{ access_token: string }>();
    expect((await userinfo(accessToken)).statusCode).toBe(200);
    const reused = await tokens(code);
    expect(reused.statusCode).toBe(400);
    expect(reused.json()).toMatchObject({ error: 'invalid_grant' });
    expect((await userinfo(accessToken)).statusCode).toBe(401);
    expect(reuses).toEqual([
      { grantType: 'authorization_code', clientId: 'web', accountId: ACCOUNT.id },
    ]);
  });

  it('an unknown client gets invalid_client without detail', async () => {
    const response = await tokens('any-code', 'nobody');
    expect(response.statusCode).toBe(401);
    const body = response.json<Record<string, string>>();
    expect(body['error']).toBe('invalid_client');
    expect(JSON.stringify(body)).not.toMatch(/nobody|not found|unknown/i);
  });
});

describe('SEC-PROT-11: introspection and revocation', () => {
  const endpoint = (path: string, form: Record<string, string>, authorization?: string) =>
    app.inject({
      method: 'POST',
      url: `/realms/acme/protocol/openid-connect/${path}`,
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(authorization === undefined ? {} : { authorization }),
      },
      payload: new URLSearchParams(form).toString(),
    });
  const basic = (secret: string) => `Basic ${Buffer.from(`api:${secret}`).toString('base64')}`;
  async function accessToken() {
    const code = redirectParams((await signIn('web', 'openid')).headers.location).get('code') ?? '';
    return (await tokens(code)).json<{ access_token: string }>().access_token;
  }

  it('answer nobody without client authentication', async () => {
    const token = await accessToken();
    for (const path of ['token/introspect', 'revoke']) {
      expect((await endpoint(path, { token })).statusCode, path).toBe(400);
      const wrong = await endpoint(path, { token }, basic('wrong'));
      expect(wrong.statusCode, path).toBe(401);
      expect(wrong.json(), path).toMatchObject({ error: 'invalid_client' });
      // A confidential client cannot get by with its name alone.
      expect((await endpoint(path, { token, client_id: 'api' })).statusCode, path).toBe(401);
    }
    expect((await userinfo(token)).statusCode).toBe(200);
  });

  it('introspection is for confidential clients: a public one learns nothing, even of its own', async () => {
    const token = await accessToken();
    const open = await endpoint('token/introspect', { token, client_id: 'web' });
    expect(open.json()).toEqual({ active: false });
    const known = await endpoint('token/introspect', { token }, basic(API_SECRET));
    expect(known.json()).toMatchObject({ active: true, sub: ACCOUNT.id, client_id: 'web' });
  });

  it('a client revokes its own tokens only', async () => {
    const token = await accessToken();
    await endpoint('revoke', { token, client_id: 'demo' });
    expect((await endpoint('revoke', { token }, basic(API_SECRET))).statusCode).toBe(400);
    expect((await userinfo(token)).statusCode).toBe(200);
    expect((await endpoint('revoke', { token, client_id: 'web' })).statusCode).toBe(200);
    expect((await userinfo(token)).statusCode).toBe(401);
  });
});

describe('reuse when the audit store fails', () => {
  it('still revokes the grant and reports the failure', async () => {
    const resumed = await signIn('web', 'openid');
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    const { access_token: accessToken } = (await tokens(code)).json<{ access_token: string }>();
    failAudit = true;
    try {
      expect((await tokens(code)).statusCode).toBe(400);
    } finally {
      failAudit = false;
    }
    expect((await userinfo(accessToken)).statusCode).toBe(401);
    expect(failed).toHaveBeenCalledWith(new Error('audit store down'));
    failed.mockClear();
  });
});

describe('refresh tokens (SEC-PROT-05)', () => {
  async function offlineTokens() {
    const resumed = await signIn('web', 'openid offline_access', {
      extra: { prompt: 'consent' },
      consent: { scope: 'openid offline_access' },
    });
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    const response = await tokens(code);
    expect(response.statusCode).toBe(200);
    return response.json<{ access_token: string; refresh_token: string }>();
  }

  it('rotates on every use', async () => {
    const first = await offlineTokens();
    expect(first.refresh_token).toEqual(expect.any(String));
    const second = await refresh(first.refresh_token);
    expect(second.statusCode).toBe(200);
    const rotated = second.json<{ refresh_token: string }>().refresh_token;
    expect(rotated).not.toBe(first.refresh_token);
    expect((await refresh(rotated)).statusCode).toBe(200);
  });

  it('reusing a rotated refresh token revokes the whole grant and writes an audit event', async () => {
    reuses.length = 0;
    const first = await offlineTokens();
    const second = (await refresh(first.refresh_token)).json<{
      access_token: string;
      refresh_token: string;
    }>();
    expect((await userinfo(second.access_token)).statusCode).toBe(200);

    const replay = await refresh(first.refresh_token);
    expect(replay.statusCode).toBe(400);
    expect(replay.json()).toMatchObject({ error: 'invalid_grant' });
    expect(reuses).toEqual([
      { grantType: 'refresh_token', clientId: 'web', accountId: ACCOUNT.id },
    ]);

    // The legitimate holder's newer tokens die with the grant.
    expect((await refresh(second.refresh_token)).statusCode).toBe(400);
    expect((await userinfo(second.access_token)).statusCode).toBe(401);
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('resource indicators (SEC-PROT-06)', () => {
  it('admin-api tokens of the system realm are 5-minute JWTs with aud=vrata-admin-api', async () => {
    const resumed = await signIn('web', 'openid admin', {
      realm: 'system',
      extra: { resource: ADMIN_API_RESOURCE },
    });
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    const response = await tokens(code, 'web', { resource: ADMIN_API_RESOURCE }, 'system');
    expect(response.statusCode).toBe(200);
    const body = response.json<{ access_token: string; scope: string }>();
    const { header, payload } = decodeJwt(body.access_token);
    expect(header).toMatchObject({ typ: 'at+jwt', alg: 'ES256' });
    expect(payload).toMatchObject({
      iss: `${PUBLIC_AUTH_URL}/realms/system`,
      aud: 'vrata-admin-api',
      sub: ACCOUNT.id,
      client_id: 'web',
      scope: 'admin',
      // B1.19: admin-api requires MFA for writes from these.
      acr: 'vrata:loa:2',
      amr: ['pwd', 'otp'],
    });
    expect(Number(payload['exp']) - Number(payload['iat'])).toBe(300);
    const jwks = (
      await app.inject({ method: 'GET', url: '/realms/system/protocol/openid-connect/certs' })
    ).json<{
      keys: { kid: string }[];
    }>();
    expect(jwks.keys.map((key) => key.kid)).toContain(header['kid']);
  });

  it('the console flow: refreshing gives another admin token that still shows MFA', async () => {
    const resumed = await signIn('web', 'openid offline_access admin', {
      realm: 'system',
      extra: { resource: ADMIN_API_RESOURCE, prompt: 'consent' },
    });
    const resource = { resource: ADMIN_API_RESOURCE };
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    const first = (await tokens(code, 'web', resource, 'system')).json<{ refresh_token: string }>();
    const refreshed = await tokenRequest(
      {
        grant_type: 'refresh_token',
        refresh_token: first.refresh_token,
        client_id: 'web',
        ...resource,
      },
      'system',
    );
    expect(refreshed.statusCode).toBe(200);
    const body = refreshed.json<{ access_token: string; refresh_token: string }>();
    expect(body.refresh_token).not.toBe(first.refresh_token);
    expect(decodeJwt(body.access_token).payload).toMatchObject({
      aud: 'vrata-admin-api',
      scope: 'admin',
      acr: 'vrata:loa:2',
      amr: ['pwd', 'otp'],
    });
  });

  it.each([
    ['system', 400],
    // Elsewhere offline access outlives the browser session, as OpenID Connect means it.
    ['acme', 200],
  ])('after signing out of the %s realm, a refresh answers %i', async (realm, status) => {
    const resumed = await signIn('web', 'openid offline_access', {
      realm,
      extra: { prompt: 'consent' },
    });
    const code = redirectParams(resumed.headers.location).get('code') ?? '';
    const issued = (await tokens(code, 'web', {}, realm)).json<{ refresh_token: string }>();
    const refreshed = (token: string) =>
      tokenRequest({ grant_type: 'refresh_token', refresh_token: token, client_id: 'web' }, realm);
    const next = await refreshed(issued.refresh_token);
    expect(next.statusCode).toBe(200);

    const cookie = cookieHeader(resumed.headers['set-cookie']);
    const logout = `/realms/${realm}/protocol/openid-connect/logout`;
    const ask = await app.inject({ method: 'GET', url: logout, headers: { cookie } });
    const page = new URL(ask.headers.location ?? '', PUBLIC_AUTH_URL);
    const done = await app.inject({
      method: 'POST',
      url: `${logout}/confirm`,
      headers: {
        cookie,
        origin: PUBLIC_AUTH_URL,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: new URLSearchParams({
        xsrf: parseLogoutFragment(page.hash)?.xsrf ?? '',
        logout: 'yes',
      }).toString(),
    });
    expect(done.statusCode).toBe(200);
    const { refresh_token: rotated } = next.json<{ refresh_token: string }>();
    expect((await refreshed(rotated)).statusCode).toBe(status);
  });

  it.each([
    ['acme', ADMIN_API_RESOURCE, 'web'],
    ['system', 'https://evil.example/api', 'web'],
    ['system', 'vrata-admin-api', 'web'],
    // A20: a third-party client of the system realm never gets an admin token.
    ['system', ADMIN_API_RESOURCE, 'demo'],
  ])('realm %s refuses resource %s to client %s', async (realm, resource, clientId) => {
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      scope: 'openid admin',
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      resource,
    });
    const response = await app.inject({
      method: 'GET',
      url: `/realms/${realm}/protocol/openid-connect/auth?${query.toString()}`,
    });
    expect(redirectParams(response.headers.location).get('error')).toBe('invalid_target');
  });
});
