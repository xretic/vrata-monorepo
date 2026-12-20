// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { clientKind } from './kind';
import { redirectUriProblem } from './redirect-uri';

describe('redirectUriProblem', () => {
  it.each([
    ['https://app.example.com/callback', undefined],
    ['https://*.example.com/callback', 'wildcard'],
    ['app.example.com/callback', 'notUrl'],
    ['', 'notUrl'],
    ['https://', 'notUrl'],
    ['http://app.example.com/callback', 'scheme'],
    ['data:text/html,callback', 'scheme'],
    ['https://app.example.com/#x', 'fragment'],
    ['https://app.example.com/#', 'fragment'],
    ['https://user:pass@app.example.com/', 'credentials'],
    [`https://app.example.com/${'a'.repeat(2_048)}`, 'tooLong'],
  ])('SEC-PROT-03: %s → %s', (value, problem) => {
    expect(redirectUriProblem(value)).toBe(problem);
  });
});

describe('clientKind', () => {
  it('tells the three kinds apart', () => {
    const web = ['authorization_code', 'refresh_token'];
    expect(clientKind({ type: 'confidential', grantTypes: web })).toBe('server');
    expect(clientKind({ type: 'public', grantTypes: web })).toBe('public');
    expect(clientKind({ type: 'confidential', grantTypes: ['client_credentials'] })).toBe(
      'service',
    );
  });
});
