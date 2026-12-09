// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { containsPlaceholder, containsReservedName } from './example-values.js';

describe('containsPlaceholder', () => {
  it.each([
    'change-me',
    'CHANGEME',
    'please_change_me',
    'replace-me',
    'placeholder',
    'example-secret',
  ])('detects %s', (value) => {
    expect(containsPlaceholder(value)).toBe(true);
  });

  it.each(['k3Jx9vQ2mR7tL0pZ', 'vrata', 'postgres'])('accepts %s', (value) => {
    expect(containsPlaceholder(value)).toBe(false);
  });
});

describe('containsReservedName', () => {
  it.each([
    'https://auth.localhost',
    'http://localhost:3000',
    'https://auth.example.com',
    'https://example.org',
    'Vrata Dev <no-reply@example.test>',
    'https://idp.example',
    'https://x.invalid',
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
  ])('detects %s', (value) => {
    expect(containsReservedName(value)).toBe(true);
  });

  it.each([
    'https://auth.acme.com',
    'Acme <no-reply@acme.com>',
    'https://login.corp.internal',
    'https://examples.com',
    'https://test.acme.com',
  ])('accepts %s', (value) => {
    expect(containsReservedName(value)).toBe(false);
  });
});
