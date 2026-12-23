// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { realmSettings } from './realm-settings.js';

describe('realmSettings', () => {
  it('defaults to a closed realm: no registration, no MFA requirement', () => {
    expect(realmSettings.parse({})).toEqual({
      locale: 'en',
      registration: { enabled: false },
      password: {},
      mfa: { required: false },
    });
  });

  it.each([
    { registration: { enabled: 'yes' } },
    { password: { minLength: 4 } },
    { locale: 'xx' },
    { extra: 1 },
  ])('refuses %j', (settings) => {
    expect(realmSettings.safeParse(settings).success).toBe(false);
  });
});
