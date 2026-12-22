// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { accountLink, logoutPagePath, logoutRedirect, parseLogoutFragment } from './links.js';

const TOKEN = 'A'.repeat(42) + '_';

describe('accountLink', () => {
  it('SEC-DATA-03: puts the token in the fragment, never in path or query', () => {
    const link = accountLink('https://auth.example.test/realms/system', 'reset-password', TOKEN);
    expect(link).toBe(
      `https://auth.example.test/realms/system/account/reset-password#token=${TOKEN}`,
    );
    const url = new URL(link);
    expect(url.pathname + url.search).not.toContain(TOKEN);
  });

  it.each([
    ['a short token', 'https://auth.example.test/realms/system', 'abc'],
    [
      'a token with other characters',
      'https://auth.example.test/realms/system',
      `${'A'.repeat(42)}#`,
    ],
    ['a URL without realm', 'https://auth.example.test', TOKEN],
    ['a URL with query', 'https://auth.example.test/realms/system?x=1', TOKEN],
    ['a nested path', 'https://auth.example.test/realms/system/extra', TOKEN],
  ])('refuses %s', (_name, url, token) => {
    expect(() => accountLink(url, 'verify-email', token)).toThrow(TypeError);
  });
});

describe('sign-out page', () => {
  const xsrf = 'ab'.repeat(24);

  it.each([true, false])('carries the secret in the fragment and reads it back (%s)', (confirm) => {
    const url = new URL(logoutPagePath('acme', { xsrf, confirm }), 'https://auth.example.test');
    expect(url.pathname).toBe('/realms/acme/account/logout');
    expect(url.pathname + url.search).not.toContain(xsrf);
    expect(parseLogoutFragment(url.hash)).toEqual({ xsrf, confirm });
  });

  it('takes both forms of the secret oidc-provider makes', () => {
    const nanoid = 'V1StGXR8_Z5jdHi6B-myT';
    const path = logoutPagePath('acme', { xsrf: nanoid, confirm: false });
    expect(parseLogoutFragment(path.slice(path.indexOf('#')))?.xsrf).toBe(nanoid);
  });

  it('asks when in doubt, and ignores a page the idp did not open', () => {
    expect(parseLogoutFragment(`#xsrf=${xsrf}`)).toEqual({ xsrf, confirm: true });
    expect(parseLogoutFragment('')).toBeUndefined();
    expect(parseLogoutFragment('#xsrf=<script>&confirm=no')).toBeUndefined();
  });

  it('only ever navigates to a web address', () => {
    const redirectTo = 'https://app.example.test/bye?state=1';
    expect(logoutRedirect.parse({ redirectTo })).toEqual({ redirectTo });
    const script = ['java', 'script:alert(1)'].join('');
    expect(logoutRedirect.safeParse({ redirectTo: script }).success).toBe(false);
  });

  it('refuses a realm or secret that could change the address', () => {
    expect(() => logoutPagePath('../x', { xsrf, confirm: true })).toThrow(TypeError);
    expect(() => logoutPagePath('acme', { xsrf: 'a&b', confirm: true })).toThrow(TypeError);
  });
});
