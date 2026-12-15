// SPDX-License-Identifier: Apache-2.0
// B1.7 acceptance: the realm provider as mounted on the public listener.

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createLogger } from '@vrata/logger';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import { SIGNING_ALG_ALLOW_LIST } from './configuration.js';
import { createProviderRegistry } from './registry.js';
import { PUBLIC_AUTH_URL, REDIRECT_URI, testRealmProvider } from './test-support.js';

const ISSUER = `${PUBLIC_AUTH_URL}/realms/acme`;
const AUTH = '/realms/acme/protocol/openid-connect/auth';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

let apps: IdpApps;
let app: NestFastifyApplication;

beforeAll(async () => {
  // RSA-3072 key generation takes a moment.
  const realmProvider = await testRealmProvider();
  const registry = createProviderRegistry({
    load: (realm) => Promise.resolve(realm === 'acme' ? realmProvider : undefined),
  });
  const logger = createLogger({
    service: 'idp-test',
    level: 'fatal',
    destination: new Writable({
      write: (_c, _e, done) => {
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

  it('a valid request goes to the login app with realm-scoped, secure cookies (no dev interactions)', async () => {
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
