// SPDX-License-Identifier: Apache-2.0
// The first administrator's journey through the running containers (scripts/system-test.mjs): from
// the bootstrap link to managing Vrata, the way the console will do it, through Caddy and TLS.
//
// Runs inside the admin-api image (`node integration/journey.ts <bootstrap link>`), so it has that
// service's configuration, networks and packages. No test runner: the image has none.

import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { adminApiConfig, loadConfigOrExit } from '@vrata/config';
import { loadKeyringFile, randomToken, totpCode, totpStep } from '@vrata/crypto';
import { createClient, createDatabase, findRealmBySlug } from '@vrata/db';

const config = loadConfigOrExit(adminApiConfig);
const ISSUER = config.adminIssuer;
const ORIGIN = new URL(ISSUER).origin;
const OIDC = `${ISSUER}/protocol/openid-connect`;
const IDP_INTERNAL = 'http://idp:3010';
const ADMIN_API = 'http://admin-api:3001';
/** Caddy's fixed address (compose.yaml): the only proxy the idp trusts. */
const CADDY = '10.213.0.10';
const RESOURCE = 'urn:vrata:admin-api';
const REDIRECT_URI = 'https://console.example.test/auth/callback';
// RFC 7636 appendix B example pair.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

const steps: string[] = [];
async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
  steps.push(name);
  const result = await work();
  process.stdout.write(`ok    ${name}\n`);
  return result;
}

/** Cookies as a browser keeps them: a newer one replaces the older one of the same name. */
const jar = new Map<string, string>();
async function browser(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const response = await fetch(url, { ...init, headers, redirect: 'manual' });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair = ''] = cookie.split(';', 1);
    const name = pair.slice(0, pair.indexOf('='));
    const value = pair.slice(name.length + 1);
    if (value === '') jar.delete(name);
    else jar.set(name, value);
  }
  return response;
}

async function json<T>(response: Response, status = 200): Promise<T> {
  const body = await response.text();
  equal(response.status, status, `${response.url}: ${body.slice(0, 300)}`);
  return JSON.parse(body) as T;
}

function location(response: Response): string {
  equal(response.status, 303, `${response.url} should redirect`);
  return new URL(response.headers.get('location') ?? '', ORIGIN).href;
}

const authorize = (extra: Record<string, string> = {}) =>
  browser(
    `${OIDC}/auth?${new URLSearchParams({
      client_id: 'console',
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'openid offline_access admin',
      resource: RESOURCE,
      prompt: 'consent',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      ...extra,
    }).toString()}`,
  );

/** The login app's call to the interaction API of the step the browser is at. */
const interact = (interaction: string, action: string, body: unknown, headers = {}) =>
  browser(`${interaction}/api/${action}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

function base32Decode(text: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = Array.from(text, (char) => alphabet.indexOf(char).toString(2).padStart(5, '0')).join(
    '',
  );
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (byte) => Number.parseInt(byte, 2));
}

interface Tokens {
  readonly access_token: string;
  readonly refresh_token: string;
}
let clientSecret = '';
const tokenRequest = (form: Record<string, string>) =>
  fetch(`${OIDC}/token`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`console:${encodeURIComponent(clientSecret)}`).toString('base64')}`,
    },
    body: new URLSearchParams({ resource: RESOURCE, ...form }),
  });
const refresh = (token: string) =>
  tokenRequest({ grant_type: 'refresh_token', refresh_token: token });

const api = (path: string, token?: string, body?: unknown) =>
  fetch(`${ADMIN_API}/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function journey(link: string): Promise<void> {
  const password = randomToken();
  const email = 'root@example.test';

  await step('the bootstrap link sets the password, once', async () => {
    const url = new URL(link);
    equal(`${url.origin}${url.pathname}`, `${ISSUER}/account/reset-password`);
    const token = new URLSearchParams(url.hash.slice(1)).get('token');
    const complete = () =>
      fetch(`${IDP_INTERNAL}/realms/system/account/password-reset/complete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
    deepEqual(await json(await complete()), { result: 'password_changed' });
    deepEqual(await json(await complete(), 400), { error: 'invalid_token' });
    // A sign-in in the very second of the reset is void (SEC-AUTH-07); a person is never that fast.
    await new Promise((done) => setTimeout(done, 1_100));
  });

  await step('the console client exists (what the seed will do, B1.3)', async () => {
    const database = createDatabase(config.database, { maxConnections: 1 });
    try {
      const realm = await findRealmBySlug(database.db, 'system');
      const created = await createClient(
        database.db,
        loadKeyringFile(config.kekFile),
        realm?.id ?? '',
        {
          clientId: 'console',
          type: 'confidential',
          firstParty: true,
          name: 'Console',
          redirectUris: [REDIRECT_URI],
          postLogoutRedirectUris: [],
          grantTypes: ['authorization_code', 'refresh_token'],
        },
        { adminId: 'system-test' },
      );
      ok(created.ok);
      clientSecret = created.secret ?? '';
    } finally {
      await database.close();
    }
  });

  await step('the edge serves discovery with its own headers and hides the internals', async () => {
    const discovery = await browser(`${ISSUER}/.well-known/openid-configuration`);
    match(discovery.headers.get('strict-transport-security') ?? '', /max-age=63072000/);
    equal(discovery.headers.get('server'), null);
    equal((await json<{ issuer: string }>(discovery)).issuer, ISSUER);
    for (const path of ['/healthz', '/readyz', '/metrics']) {
      equal((await browser(`${ORIGIN}${path}`)).status, 404, path);
    }
    // Account actions with a token in the body exist on the internal listener only (SEC-NET-02).
    const outside = await browser(`${ISSUER}/account/password-reset/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    notEqual(outside.status, 200);
  });

  const next = await step('password, then the authenticator app must be set up', async () => {
    const login = location(await authorize());
    match(login, /\/realms\/system\/interaction\/[\w-]+$/);
    deepEqual(await json(await interact(login, 'password', { email, password: 'wrong' }), 401), {
      error: 'invalid_credentials',
    });
    equal((await interact(login, 'password', { email, password }, { origin: 'null' })).status, 403);
    // A client cannot choose the address the audit log records.
    const forged = { 'x-forwarded-for': '203.0.113.9' };
    const accepted = await interact(login, 'password', { email, password }, forged);
    const { redirectTo } = await json<{ redirectTo: string }>(accepted);

    const mfa = location(await browser(redirectTo));
    const enrollment = await json<{ secret: string }>(await interact(mfa, 'totp/enroll', {}));
    const seed = base32Decode(enrollment.secret);
    const confirmed = await interact(mfa, 'totp', {
      code: totpCode(seed, totpStep(new Date())),
    });
    return (await json<{ redirectTo: string }>(confirmed)).redirectTo;
  });

  const tokens = await step('tokens for the console, without a consent screen', async () => {
    const callback = new URL(location(await browser(next)));
    equal(`${callback.origin}${callback.pathname}`, REDIRECT_URI, callback.href);
    equal(callback.searchParams.get('iss'), ISSUER);
    return json<Tokens>(
      await tokenRequest({
        grant_type: 'authorization_code',
        code: callback.searchParams.get('code') ?? '',
        redirect_uri: REDIRECT_URI,
        code_verifier: VERIFIER,
      }),
    );
  });

  const me = await step('admin-api knows the owner', async () => {
    equal((await api('/me')).status, 401);
    const body = await json<{ sub: string; roles: string[]; mfa: boolean }>(
      await api('/me', tokens.access_token),
    );
    deepEqual([body.roles, body.mfa], [['owner'], true]);
    return body;
  });

  await step('the owner manages clients and reads the audit log', async () => {
    const client = {
      clientId: 'shop',
      type: 'public',
      name: 'Shop',
      redirectUris: ['https://shop.example.test/cb'],
      grantTypes: ['authorization_code'],
    };
    const path = '/realms/system/clients';
    await json(await api(path, tokens.access_token, client), 201);
    equal((await api(path, tokens.access_token, client)).status, 409);
    const list = await json<{ items: { clientId: string }[]; next: null }>(
      await api(`${path}?limit=2`, tokens.access_token),
    );
    deepEqual([list.items.map((item) => item.clientId), list.next], [['console', 'shop'], null]);

    const audit = await json<{
      items: { action: string; outcome: string; ip: string | null }[];
    }>(await api('/realms/system/audit', tokens.access_token));
    const actions = new Set(audit.items.map((event) => `${event.action}:${event.outcome}`));
    for (const expected of [
      'admin.bootstrap:success',
      'user.password_reset:success',
      'user.login:failure',
      'user.login:success',
      'user.mfa_enrolled:success',
      'client.created:success',
      'client.created:failure',
    ]) {
      ok(actions.has(expected), `${expected} is missing in ${[...actions].join(', ')}`);
    }
    const logins = audit.items.filter((event) => event.action === 'user.login');
    for (const { ip } of logins) {
      ok(ip !== null && ip !== CADDY && ip !== '203.0.113.9', `address of a login: ${String(ip)}`);
      match(ip, /^10\.213\.0\./);
    }
  });

  await step('refreshing rotates; a stolen old token ends them all', async () => {
    const second = await json<Tokens>(await refresh(tokens.refresh_token));
    equal((await api('/me', second.access_token)).status, 200);
    equal((await refresh(tokens.refresh_token)).status, 400);
    equal((await refresh(second.refresh_token)).status, 400);
  });

  await step('signing the owner out everywhere ends the browser session', async () => {
    const before = new URL(location(await authorize()));
    equal(before.origin, new URL(REDIRECT_URI).origin);
    const path = `/realms/system/users/${me.sub}/revoke-sessions`;
    const { revoked } = await json<{ revoked: number }>(await api(path, tokens.access_token, {}));
    ok(revoked > 0);
    match(location(await authorize()), /\/interaction\/[\w-]+$/);
  });
}

try {
  await journey(process.argv[2] ?? '');
} catch (error) {
  process.stderr.write(`FAIL  ${steps.at(-1) ?? 'start'}\n`);
  throw error;
}
