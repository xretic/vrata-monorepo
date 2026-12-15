// SPDX-License-Identifier: Apache-2.0
// B1.11 acceptance: the interaction API as mounted on both listeners.

import { Writable } from 'node:stream';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { hashPassword, randomToken } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBlocklist } from '@vrata/domain';
import { createPasswordAuthenticator } from '../authn/password.js';
import { createPasswordReset } from '../registration/password-reset.js';
import { createRegistration } from '../registration/registration.js';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import { createProviderRegistry } from '../oidc/registry.js';
import { ACCOUNT, PUBLIC_AUTH_URL, REDIRECT_URI, testRealmProvider } from '../oidc/test-support.js';
import type { LoginEvent } from './services.js';

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const PASSWORD = `${randomToken()}-correct`;
const AUTH = '/realms/acme/protocol/openid-connect/auth';

let apps: IdpApps;
let app: NestFastifyApplication;
let internal: NestFastifyApplication;
const events: LoginEvent[] = [];
const registered: { email: string; passwordHash: string }[] = [];
const VERIFY_TOKEN = randomToken();
const RESET_TOKEN = randomToken();
const resetRequests: string[] = [];
let storedHash = '';

beforeAll(async () => {
  // acme allows registration; beta does not (test-support).
  const providers = new Map([
    ['acme', await testRealmProvider()],
    ['beta', await testRealmProvider('beta')],
  ]);
  const registry = createProviderRegistry({
    load: (realm) => Promise.resolve(providers.get(realm)),
  });
  const hash = await hashPassword(PASSWORD);
  storedHash = hash;
  const passwords = await createPasswordAuthenticator({
    findLogin: (_realmId, email) =>
      Promise.resolve(
        email === ACCOUNT.email ? { userId: ACCOUNT.id, hash, active: true } : undefined,
      ),
    rehash: () => Promise.resolve(),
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
    {
      registry,
      publicAuthUrl: PUBLIC_AUTH_URL,
      interaction: {
        passwords,
        login: (event) => {
          events.push(event);
          return Promise.resolve();
        },
        registration: createRegistration({
          blocklist: createBlocklist([]),
          register: (input) => {
            registered.push(input);
            return Promise.resolve();
          },
        }),
        verifyEmail: (realmId, token) =>
          Promise.resolve({ ok: realmId === 'acme-id' && token === VERIFY_TOKEN }),
        passwordReset: createPasswordReset({
          blocklist: createBlocklist([]),
          request: (_realmId, email) => {
            resetRequests.push(email);
            return Promise.resolve();
          },
          complete: async (realmId, token, choose) => {
            if (realmId !== 'acme-id' || token !== RESET_TOKEN) {
              return { ok: false, reason: 'invalid_token' };
            }
            const chosen = await choose(storedHash);
            if (!chosen.ok) return chosen;
            storedHash = chosen.hash;
            return { ok: true, userId: ACCOUNT.id };
          },
        }),
      },
    },
  );
  app = apps.publicApp;
  internal = apps.internalApp;
}, 60_000);

afterAll(async () => {
  await apps.close();
});

beforeEach(() => {
  events.length = 0;
});

function cookieHeader(setCookie: string | string[] | undefined): string {
  return ([] as string[])
    .concat(setCookie ?? [])
    .map((cookie) => cookie.slice(0, cookie.indexOf(';')))
    .join('; ');
}

function mergeCookies(...headers: string[]): string {
  const jar = new Map<string, string>();
  for (const pair of headers.flatMap((header) => header.split('; ')).filter(Boolean)) {
    jar.set(pair.slice(0, pair.indexOf('=')), pair);
  }
  return [...jar.values()].join('; ');
}

/** Starts an authorization request; returns the interaction uid and its cookies. */
async function start(clientId = 'web', scope = 'openid email', realm = 'acme') {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope,
    state: 's',
    response_type: 'code',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
  });
  const response = await app.inject({
    method: 'GET',
    url: `/realms/${realm}/protocol/openid-connect/auth?${query.toString()}`,
  });
  const uid = /\/interaction\/([\w-]+)$/.exec(response.headers.location ?? '')?.[1] ?? '';
  return { uid, cookie: cookieHeader(response.headers['set-cookie']) };
}

function post(
  uid: string,
  step: string,
  body: unknown,
  cookie: string,
  headers: Record<string, string> = {},
  realm = 'acme',
) {
  return app.inject({
    method: 'POST',
    url: `/realms/${realm}/interaction/${uid}/api/${step}`,
    headers: { origin: PUBLIC_AUTH_URL, 'content-type': 'application/json', cookie, ...headers },
    payload: JSON.stringify(body),
  });
}

/** Follows a redirectTo back into the provider (the browser's location.assign). */
function resume(redirectTo: string, cookie: string) {
  return app.inject({ method: 'GET', url: new URL(redirectTo).pathname, headers: { cookie } });
}

describe('SEC-SESS-03: only same-origin JSON calls change state', () => {
  it.each([
    ['no Origin', { origin: '' }, 403],
    ['another Origin', { origin: 'https://evil.example' }, 403],
    ['the http origin', { origin: 'http://auth.example.test' }, 403],
    ['a form post', { 'content-type': 'application/x-www-form-urlencoded' }, 403],
    ['text/plain', { 'content-type': 'text/plain' }, 415],
  ])('refuses %s', async (_name, headers, status) => {
    const { uid, cookie } = await start();
    const response = await post(
      uid,
      'password',
      { email: ACCOUNT.email, password: PASSWORD },
      cookie,
      headers,
    );
    expect([status, 415]).toContain(response.statusCode);
    expect(response.statusCode).not.toBe(200);
    expect(events).toEqual([]);
  });
});

describe('POST password', () => {
  it('SEC-AUTH-03: unknown e-mail and wrong password get the same status and body', async () => {
    const first = await start();
    const unknown = await post(
      first.uid,
      'password',
      { email: 'nobody@example.test', password: PASSWORD },
      first.cookie,
    );
    const second = await start();
    const wrong = await post(
      second.uid,
      'password',
      { email: ACCOUNT.email, password: 'wrong-password-1' },
      second.cookie,
    );
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.body).toBe(wrong.body);
    expect(unknown.json()).toEqual({ error: 'invalid_credentials' });
    const headerNames = (response: typeof unknown) => Object.keys(response.headers).sort();
    expect(headerNames(unknown)).toEqual(headerNames(wrong));
    // Audited with the reason, never with the typed e-mail.
    expect(events.map(({ outcome, reason, userId }) => ({ outcome, reason, userId }))).toEqual([
      { outcome: 'failure', reason: 'unknown_account', userId: undefined },
      { outcome: 'failure', reason: 'wrong_password', userId: ACCOUNT.id },
    ]);
    expect(JSON.stringify(events)).not.toContain('nobody@example.test');
  });

  it('signs in and continues the authorization; a first-party client gets a code', async () => {
    const { uid, cookie } = await start();
    const response = await post(
      uid,
      'password',
      { email: ACCOUNT.email, password: PASSWORD },
      cookie,
    );
    expect(response.statusCode).toBe(200);
    const { redirectTo } = response.json<{ redirectTo: string }>();
    expect(redirectTo).toBe(`${PUBLIC_AUTH_URL}${AUTH}/${uid}`);
    expect(events).toEqual([
      expect.objectContaining({
        outcome: 'success',
        userId: ACCOUNT.id,
        clientId: 'web',
        realmId: 'acme-id',
      }),
    ]);
    const resumed = await resume(redirectTo, cookie);
    expect(resumed.statusCode).toBe(303);
    expect(new URL(resumed.headers.location ?? '').searchParams.get('code')).toEqual(
      expect.any(String),
    );
  });

  it('refuses malformed bodies and steps that are not due', async () => {
    const { uid, cookie } = await start();
    expect((await post(uid, 'password', { email: ACCOUNT.email }, cookie)).json()).toEqual({
      error: 'invalid_request',
    });
    expect((await post(uid, 'consent', {}, cookie)).json()).toEqual({ error: 'invalid_request' });
    expect((await post(uid, 'abort', { extra: 1 }, cookie)).json()).toEqual({
      error: 'invalid_request',
    });
  });

  it('needs the interaction cookie of this very interaction', async () => {
    const first = await start();
    const second = await start();
    const body = { email: ACCOUNT.email, password: PASSWORD };
    for (const response of [
      await post(first.uid, 'password', body, ''),
      await post(first.uid, 'password', body, second.cookie),
    ]) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'interaction_expired' });
    }
    const unknownRealm = await app.inject({
      method: 'POST',
      url: `/realms/nobody/interaction/${first.uid}/api/password`,
      headers: {
        origin: PUBLIC_AUTH_URL,
        'content-type': 'application/json',
        cookie: first.cookie,
      },
      payload: JSON.stringify(body),
    });
    expect(unknownRealm.statusCode).toBe(404);
    expect(events).toEqual([]);
  });
});

describe('POST consent and abort', () => {
  it('a third-party client asks for consent; consenting grants what was missing and yields a code', async () => {
    const { uid, cookie } = await start('demo', 'openid email');
    const login = await post(uid, 'password', { email: ACCOUNT.email, password: PASSWORD }, cookie);
    const toConsent = await resume(login.json<{ redirectTo: string }>().redirectTo, cookie);
    const consentUid = /\/interaction\/([\w-]+)$/.exec(toConsent.headers.location ?? '')?.[1] ?? '';
    // Like a browser: newer cookies replace older ones of the same name.
    const consentCookie = mergeCookies(cookie, cookieHeader(toConsent.headers['set-cookie']));

    const details = await internal.inject({
      method: 'GET',
      url: `/realms/acme/interaction/${consentUid}`,
      headers: { cookie: consentCookie },
    });
    expect(details.json()).toEqual({
      uid: consentUid,
      prompt: {
        name: 'consent',
        reasons: expect.any(Array) as unknown,
        missingScopes: ['openid', 'email'],
        missingClaims: [],
      },
      client: { clientId: 'demo' },
      params: { scope: 'openid email' },
    });

    const consent = await post(consentUid, 'consent', {}, consentCookie);
    expect(consent.statusCode).toBe(200);
    const done = await resume(consent.json<{ redirectTo: string }>().redirectTo, consentCookie);
    expect(new URL(done.headers.location ?? '').searchParams.get('code')).toEqual(
      expect.any(String),
    );
  });

  it('abort returns access_denied to the client', async () => {
    const { uid, cookie } = await start();
    const aborted = await post(uid, 'abort', {}, cookie);
    expect(aborted.statusCode).toBe(200);
    const done = await resume(aborted.json<{ redirectTo: string }>().redirectTo, cookie);
    const params = new URL(done.headers.location ?? '').searchParams;
    expect(params.get('error')).toBe('access_denied');
    expect(params.has('code')).toBe(false);
  });
});

describe('interaction details', () => {
  it('are served on the internal listener only', async () => {
    const { uid, cookie } = await start();
    const details = await internal.inject({
      method: 'GET',
      url: `/realms/acme/interaction/${uid}`,
      headers: { cookie },
    });
    expect(details.statusCode).toBe(200);
    expect(details.json()).toMatchObject({
      uid,
      prompt: { name: 'login' },
      client: { clientId: 'web' },
    });
    const onPublic = await app.inject({
      method: 'GET',
      url: `/realms/acme/interaction/${uid}`,
      headers: { cookie },
    });
    expect(onPublic.statusCode).toBe(404);
    const noCookie = await internal.inject({
      method: 'GET',
      url: `/realms/acme/interaction/${uid}`,
    });
    expect(noCookie.json()).toEqual({ error: 'interaction_expired' });
  });
});

describe('POST register (B1.14)', () => {
  const strong = 'correct horse battery staple';

  it('SEC-AUTH-03: answers check_inbox for any acceptable request, new or taken e-mail', async () => {
    registered.length = 0;
    const first = await start();
    const fresh = await post(
      first.uid,
      'register',
      { email: 'new@example.test', password: strong },
      first.cookie,
    );
    const second = await start();
    const taken = await post(
      second.uid,
      'register',
      { email: ACCOUNT.email, password: strong },
      second.cookie,
    );
    expect(fresh.statusCode).toBe(200);
    expect(taken.statusCode).toBe(200);
    expect(fresh.body).toBe(taken.body);
    expect(fresh.json()).toEqual({ result: 'check_inbox' });
    expect(registered.map((input) => input.email)).toEqual(['new@example.test', ACCOUNT.email]);
    expect(registered[0]?.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('SEC-AUTH-02: tells why a password is too weak', async () => {
    const { uid, cookie } = await start();
    const response = await post(
      uid,
      'register',
      { email: 'new@example.test', password: 'short' },
      cookie,
    );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'weak_password', reason: 'too_short' });
  });

  it('does not exist in a realm that does not allow registration', async () => {
    const { uid, cookie } = await start('web', 'openid', 'beta');
    const response = await post(
      uid,
      'register',
      { email: 'new@example.test', password: strong },
      cookie,
      {},
      'beta',
    );
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });

  it('refuses malformed bodies and needs the interaction', async () => {
    const { uid, cookie } = await start();
    expect((await post(uid, 'register', { email: 'a@example.test' }, cookie)).json()).toEqual({
      error: 'invalid_request',
    });
    expect(
      (await post(uid, 'register', { email: 'a@example.test', password: strong }, '')).json(),
    ).toEqual({
      error: 'interaction_expired',
    });
  });
});

describe('POST account/verify-email (internal listener)', () => {
  function verify(token: unknown, realm = 'acme', target = internal) {
    return target.inject({
      method: 'POST',
      url: `/realms/${realm}/account/verify-email`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ token }),
    });
  }

  it('SEC-AUTH-06: verifies with a valid token, answers invalid_token otherwise', async () => {
    expect((await verify(VERIFY_TOKEN)).json()).toEqual({ result: 'email_verified' });
    const bad = await verify(randomToken());
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid_token' });
  });

  it('refuses malformed bodies and unknown realms, and is not on the public listener', async () => {
    expect((await verify(42)).json()).toEqual({ error: 'invalid_request' });
    expect((await verify(VERIFY_TOKEN, 'nobody')).statusCode).toBe(404);
    expect((await verify(VERIFY_TOKEN, 'acme', app)).statusCode).not.toBe(200);
  });
});

describe('POST account/password-reset (internal listener, B1.15)', () => {
  function call(step: string, body: unknown, realm = 'acme', target = internal) {
    return target.inject({
      method: 'POST',
      url: `/realms/${realm}/account/password-reset/${step}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(body),
    });
  }

  it('SEC-AUTH-03: a request answers check_inbox for known and unknown addresses alike', async () => {
    const known = await call('request', { email: ACCOUNT.email });
    const unknown = await call('request', { email: 'ghost@example.test' });
    expect(known.statusCode).toBe(200);
    expect(known.body).toBe(unknown.body);
    expect(known.json()).toEqual({ result: 'check_inbox' });
    expect(resetRequests).toEqual([ACCOUNT.email, 'ghost@example.test']);
  });

  it('completes with a valid token and an acceptable, different password', async () => {
    expect((await call('complete', { token: RESET_TOKEN, password: PASSWORD })).json()).toEqual({
      error: 'weak_password',
      reason: 'same_as_previous',
    });
    expect((await call('complete', { token: RESET_TOKEN, password: 'short' })).json()).toEqual({
      error: 'weak_password',
      reason: 'too_short',
    });
    const bad = await call('complete', {
      token: randomToken(),
      password: 'a brand new passphrase here',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid_token' });
    const done = await call('complete', {
      token: RESET_TOKEN,
      password: 'a brand new passphrase here',
    });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toEqual({ result: 'password_changed' });
  });

  it('refuses malformed bodies and unknown realms, and is not on the public listener', async () => {
    expect((await call('request', {})).json()).toEqual({ error: 'invalid_request' });
    expect((await call('complete', { token: RESET_TOKEN })).json()).toEqual({
      error: 'invalid_request',
    });
    expect((await call('request', { email: ACCOUNT.email }, 'nobody')).statusCode).toBe(404);
    expect(
      (await call('complete', { token: RESET_TOKEN, password: 'x' }, 'nobody')).statusCode,
    ).toBe(404);
    expect((await call('request', { email: ACCOUNT.email }, 'acme', app)).statusCode).not.toBe(200);
  });
});
