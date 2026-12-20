// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { pageSecurity } from './page-security.js';

const request = (headers = {}) => ({
  headers: new Headers(headers),
  url: 'https://auth.example.com/realms/default/interaction/abc?x=1',
});
const nonce = btoa('test-nonce-of-enough-length');
const production = { development: false, nonce };

describe('pageSecurity', () => {
  it('SEC-WEB-01: sends exactly the required policy', () => {
    const { request: forwarded, response } = pageSecurity(request(), production);
    expect(forwarded.get('x-nonce')).toBe(nonce);
    expect(response['Content-Security-Policy']).toBe(
      `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'`,
    );
    expect(forwarded.get('content-security-policy')).toBe(response['Content-Security-Policy']);
  });

  it('SEC-WEB-01: ignores a nonce from the browser', () => {
    const { request: forwarded } = pageSecurity(request({ 'x-nonce': 'chosen' }), production);
    expect(forwarded.get('x-nonce')).toBe(nonce);
  });

  it.each(['', 'short', "x'; script-src *; x '0123456789012345"])(
    'SEC-WEB-01: refuses %j as a nonce',
    (bad) => {
      expect(() => pageSecurity(request(), { ...production, nonce: bad })).toThrow(TypeError);
    },
  );

  it('SEC-WEB-02: sends the security headers', () => {
    expect(pageSecurity(request(), production).response).toMatchObject({
      'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
  });

  it('tells the app the address of the page, whatever the browser claims', () => {
    const { request: forwarded } = pageSecurity(request({ 'x-vrata-path': '/evil' }), production);
    expect(forwarded.get('x-vrata-path')).toBe('/realms/default/interaction/abc?x=1');
  });

  it('SEC-WEB-01: relaxes the policy only for next dev', () => {
    const policy = (development: boolean) =>
      pageSecurity(request(), { development, nonce }).response['Content-Security-Policy'];
    expect(policy(true)).toContain("'unsafe-eval'");
    expect(policy(false)).not.toContain('unsafe');
  });
});
