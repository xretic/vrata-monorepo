// SPDX-License-Identifier: Apache-2.0
import { accountLink } from '@vrata/contracts/links';
import { describe, expect, it } from 'vitest';
import { parseLinkToken } from './use-link-token';

const token = 'A'.repeat(43);

describe('parseLinkToken', () => {
  it('SEC-AUTH-06: reads the token from links the backend issues', () => {
    const link = accountLink('https://auth.example.com/realms/default', 'reset-password', token);
    expect(parseLinkToken(new URL(link).hash)).toBe(token);
  });

  it.each(['', '#', '#token=', `#token=${token}A`, '#token=<script>', `#other=${token}`])(
    'refuses %j',
    (hash) => {
      expect(parseLinkToken(hash)).toBeUndefined();
    },
  );
});
