// SPDX-License-Identifier: Apache-2.0
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { Secret } from './secret.js';

// Generated at runtime: never a real-looking secret in the source (tests rules).
const value = `sentinel-${String(Date.now())}-value`;

describe('Secret', () => {
  it('reveal() returns the value', () => {
    expect(new Secret(value).reveal()).toBe(value);
  });

  it('SEC-DATA-03: never prints the value through String, templates, JSON or inspect', () => {
    const secret = new Secret(value);
    const outputs = [
      String(secret),
      [secret].join(''),
      JSON.stringify({ password: secret }),
      inspect(secret),
      inspect({ nested: { secret } }, { depth: 5 }),
    ];
    for (const output of outputs) {
      expect(output.includes(value)).toBe(false);
      expect(output.includes('[REDACTED]')).toBe(true);
    }
  });
});
