// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { accountLink } from './links.js';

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
