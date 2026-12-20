// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { promptOf, scopesOf } from './prompt';

const step = (name: string, reasons: string[] = []) =>
  promptOf({
    uid: 'abc',
    prompt: { name, reasons, missingScopes: [], missingClaims: [] },
    client: { clientId: 'shop' },
    params: {},
  });

describe('promptOf', () => {
  it('shows the step the idp asks for', () => {
    expect(step('login')).toBe('sign-in');
    expect(step('consent')).toBe('consent');
    expect(step('mfa', ['mfa_required'])).toBe('code');
    expect(step('mfa', ['mfa_enrollment_required'])).toBe('authenticator');
  });

  it('cannot continue an unknown or missing step', () => {
    expect(step('select_account')).toBe('expired');
    expect(promptOf(undefined)).toBe('expired');
  });
});

describe('scopesOf', () => {
  const ask = (missingScopes: string[], scope?: string) =>
    scopesOf({
      uid: 'abc',
      prompt: { name: 'consent', reasons: [], missingScopes, missingClaims: [] },
      client: { clientId: 'shop' },
      params: scope === undefined ? {} : { scope },
    });

  it('lists everything the app asks for, also the scopes of an API that the idp leaves out', () => {
    expect(ask(['openid'], 'openid admin')).toEqual(['openid', 'admin']);
    expect(ask(['email'], 'openid')).toEqual(['openid', 'email']);
    expect(ask([], 'openid email')).toEqual(['openid', 'email']);
    expect(ask([])).toEqual([]);
  });
});
