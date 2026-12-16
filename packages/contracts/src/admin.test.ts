// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  auditQuery,
  clientCreateRequest,
  clientUpdateRequest,
  redirectUri,
  userSearchQuery,
} from './admin.js';

const base = {
  clientId: 'shop',
  name: 'Shop',
  type: 'confidential',
  redirectUris: ['https://shop.example.test/callback'],
  grantTypes: ['authorization_code'],
};

describe('admin contracts', () => {
  it.each([
    'http://shop.example.test/cb',
    'http://127.0.0.1:8080/cb',
    'https://shop.example.test/cb#x',
    'https://shop.example.test/cb#',
    'https://*.example.test/cb',
    'https://user:pass@shop.example.test/cb',
    'com.example.app:/cb',
    ['java', 'script:alert(1)'].join(''),
    '/relative',
    `https://shop.example.test/${'a'.repeat(2048)}`,
  ])('SEC-PROT-03: refuses the redirect URI %s', (uri) => {
    expect(redirectUri.safeParse(uri).success).toBe(false);
  });

  it('accepts exact https redirect URIs with path and query', () => {
    expect(redirectUri.parse('https://shop.example.test/cb?x=1')).toBe(
      'https://shop.example.test/cb?x=1',
    );
  });

  it('builds a client create request with defaults', () => {
    expect(clientCreateRequest.parse(base)).toEqual({
      ...base,
      postLogoutRedirectUris: [],
      firstParty: false,
    });
  });

  it.each([
    ['code without redirect URI', { redirectUris: [] }],
    ['refresh without code', { grantTypes: ['refresh_token', 'client_credentials'] }],
    ['public client credentials', { type: 'public', grantTypes: ['client_credentials'] }],
    ['duplicate URI', { redirectUris: ['https://a.example.test/', 'https://a.example.test/'] }],
    ['duplicate grant', { grantTypes: ['authorization_code', 'authorization_code'] }],
    ['no grant', { grantTypes: [] }],
    ['unknown grant', { grantTypes: ['password'] }],
    ['implicit field', { response_types: ['token'] }],
    ['raw secret', { clientSecret: 'x' }],
    ['bad client id', { clientId: 'a b' }],
  ])('refuses %s', (_name, change) => {
    expect(clientCreateRequest.safeParse({ ...base, ...change }).success).toBe(false);
  });

  it('allows a confidential client_credentials client without redirect URIs', () => {
    expect(
      clientCreateRequest.safeParse({
        ...base,
        redirectUris: [],
        grantTypes: ['client_credentials'],
      }).success,
    ).toBe(true);
    expect(
      clientUpdateRequest.safeParse({
        name: 'x',
        redirectUris: [],
        grantTypes: ['authorization_code'],
      }).success,
    ).toBe(false);
  });

  it('parses query strings with bounded limits and cursors', () => {
    expect(userSearchQuery.parse({ limit: '10', email: ' Ann ' })).toEqual({
      limit: 10,
      email: 'Ann',
    });
    expect(userSearchQuery.parse({})).toEqual({ limit: 50 });
    expect(userSearchQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(userSearchQuery.safeParse({ after: 'x' }).success).toBe(false);
    expect(auditQuery.safeParse({ before: '0' }).success).toBe(false);
    expect(auditQuery.safeParse({ before: '99999999999999999999' }).success).toBe(false);
    expect(auditQuery.parse({ before: '42' })).toEqual({ limit: 50, before: '42' });
  });
});
