// SPDX-License-Identifier: Apache-2.0
import { expect, openConsole, ORIGINS, test } from './helpers.ts';

const pages = {
  login: `${ORIGINS.auth}/realms/default/interaction/none`,
  'login, unknown page': `${ORIGINS.auth}/nothing-here`,
  console: `${ORIGINS.console}/auth/failed`,
  'console, unknown page': `${ORIGINS.console}/nothing-here`,
  'demo app': `${ORIGINS.demo}/`,
  'demo app, unknown page': `${ORIGINS.demo}/nothing-here`,
};

for (const [name, url] of Object.entries(pages)) {
  test(`SEC-WEB-01/02/03: ${name} sends the security headers`, async ({ request }) => {
    const nonces = new Set<string | undefined>();
    for (let load = 0; load < 2; load += 1) {
      const response = await request.get(url);
      const headers = response.headers();
      const policy = headers['content-security-policy'] ?? '';
      const nonce = /'nonce-([^']+)'/.exec(policy)?.[1] ?? '';
      nonces.add(nonce);
      expect(policy).toBe(
        `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'`,
      );
      expect(headers).toMatchObject({
        'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-resource-policy': 'same-origin',
      });
      expect(headers['cache-control']).toContain('no-store');
      expect(headers).not.toHaveProperty('x-powered-by');
      // Every script of the page carries the nonce of this response.
      const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.length).toBeGreaterThan(0);
      for (const script of scripts) expect(script).toContain(`nonce="${nonce}"`);
    }
    expect(nonces.size).toBe(2);
  });
}

test('SEC-WEB-03: no cache keeps the redirects of a sign-in', async ({ request }) => {
  for (const url of [
    `${ORIGINS.console}/auth/login`,
    `${ORIGINS.console}/auth/callback?code=x&state=x`,
    `${ORIGINS.demo}/auth/login`,
    `${ORIGINS.demo}/auth/callback?code=x&state=x`,
  ]) {
    const response = await request.get(url, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()['cache-control']).toContain('no-store');
  }
});

test('SEC-NET-02: health checks are not public', async ({ request }) => {
  for (const origin of Object.values(ORIGINS)) {
    expect((await request.get(`${origin}/healthz`)).status()).toBe(404);
  }
});

test('the console API answers nobody without a session', async ({ request }) => {
  const api = `${ORIGINS.console}/api/realms/default`;
  for (const path of ['users', 'audit']) {
    const response = await request.get(`${api}/${path}`);
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ error: 'signed_out' });
  }
});

test('SEC-SESS-03: another site cannot write, even with the session cookie', async ({ page }) => {
  await openConsole(page, `${ORIGINS.console}/realms/default/users`);
  await expect(page).toHaveURL(/\/users$/);
  for (const path of ['/auth/logout', '/api/realms/default/clients/shop/secret']) {
    for (const origin of ['https://evil.example', ORIGINS.auth]) {
      const response = await page.request.post(`${ORIGINS.console}${path}`, {
        headers: { Origin: origin },
        data: {},
      });
      expect(response.status()).toBe(403);
    }
  }
  await page.reload();
  await expect(page).toHaveURL(/\/users$/);
});
