// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  cidrList,
  filePath,
  host,
  issuerUrl,
  mailbox,
  oneOf,
  port,
  publicOrigin,
  secretLines,
  serviceUrl,
  type FieldContext,
} from './fields.js';

const dev: FieldContext = { vrataEnv: 'development' };
const prod: FieldContext = { vrataEnv: 'production' };

describe('publicOrigin (issuer base, ADR-0010)', () => {
  const origin = publicOrigin();

  it.each(['https://auth.acme.com', 'https://auth.acme.com:8443'])('accepts %s', (raw) => {
    expect(origin.parse(raw, prod)).toBe(raw);
  });

  it.each([
    'https://auth.acme.com/',
    'https://auth.acme.com/realms',
    'https://auth.acme.com?x=1',
    'https://auth.acme.com#x',
    'https://user:pw@auth.acme.com',
    'https://Auth.Acme.com',
    'https://auth.acme.com:443',
    'http://auth.acme.com',
    'ftp://auth.acme.com',
    'auth.acme.com',
    '',
  ])('refuses %s', (raw) => {
    expect(origin.parse(raw, prod)).toBeUndefined();
  });

  it('allows http://*.localhost only outside production', () => {
    expect(origin.parse('http://auth.localhost', dev)).toBe('http://auth.localhost');
    expect(origin.parse('http://localhost:3000', dev)).toBe('http://localhost:3000');
    expect(origin.parse('http://auth.localhost', prod)).toBeUndefined();
    expect(origin.parse('http://auth.acme.com', dev)).toBeUndefined();
  });
});

describe('issuerUrl', () => {
  const issuer = issuerUrl();

  it('accepts an https URL with a path', () => {
    expect(issuer.parse('https://auth.acme.com/realms/system', prod)).toBe(
      'https://auth.acme.com/realms/system',
    );
  });

  it.each([
    'https://auth.acme.com/realms/system/',
    'https://auth.acme.com/realms/system?x=1',
    'https://auth.acme.com/realms/system#x',
    'https://u:p@auth.acme.com/realms/system',
    'http://auth.acme.com/realms/system',
  ])('refuses %s', (raw) => {
    expect(issuer.parse(raw, prod)).toBeUndefined();
  });
});

describe('serviceUrl', () => {
  const valkey = serviceUrl(['redis:', 'rediss:']);

  it('accepts the allowed schemes', () => {
    expect(valkey.parse('redis://valkey:6379', prod)).toBe('redis://valkey:6379');
    expect(valkey.parse('rediss://valkey:6380/0', prod)).toBe('rediss://valkey:6380/0');
  });

  it('refuses credentials in the URL (they belong in a _FILE secret)', () => {
    expect(valkey.parse('redis://vrata:pw@valkey:6379', prod)).toBeUndefined();
    expect(valkey.parse('redis://:pw@valkey:6379', prod)).toBeUndefined();
  });

  it('refuses other schemes', () => {
    expect(valkey.parse('http://valkey:6379', prod)).toBeUndefined();
  });
});

describe('port', () => {
  it.each(['1', '3000', '65535'])('accepts %s', (raw) => {
    expect(port().parse(raw, prod)).toBe(Number(raw));
  });

  it.each(['0', '65536', '-1', '3000.5', '30 00', 'abc', '0x50'])('refuses %s', (raw) => {
    expect(port().parse(raw, prod)).toBeUndefined();
  });
});

describe('cidrList (trusted proxies)', () => {
  it('accepts IPv4 and IPv6 ranges', () => {
    expect(cidrList().parse('10.213.0.10/32, fd00::/8', prod)).toEqual([
      '10.213.0.10/32',
      'fd00::/8',
    ]);
  });

  it.each([
    '0.0.0.0/0',
    '::/0',
    '10.0.0.1',
    '10.0.0.0/33',
    'fd00::/129',
    'not-an-ip/8',
    '10.0.0.0/8,',
  ])('refuses %s', (raw) => {
    expect(cidrList().parse(raw, prod)).toBeUndefined();
  });

  it.each([
    '0.0.0.0/1,128.0.0.0/1',
    '::/1,8000::/1',
    '0.0.0.0/7',
    '2000::/3',
    // IPv4-mapped IPv6: every IPv4 client, or half of them.
    '::ffff:0:0/96',
    '::ffff:0.0.0.0/97',
    '::ffff:10.0.0.0/103',
  ])(
    'SEC-AUTH-04: refuses ranges broader than /8, which add up to trusting every client (%s)',
    (raw) => {
      expect(cidrList().parse(raw, prod)).toBeUndefined();
    },
  );

  it('accepts a whole private network (/8)', () => {
    expect(cidrList().parse('10.0.0.0/8', prod)).toEqual(['10.0.0.0/8']);
    expect(cidrList().parse('::ffff:10.0.0.0/104', prod)).toEqual(['::ffff:10.0.0.0/104']);
  });
});

describe('other fields', () => {
  it('oneOf accepts only listed values', () => {
    const level = oneOf(['info', 'debug']);
    expect(level.parse('info', prod)).toBe('info');
    expect(level.parse('INFO', prod)).toBeUndefined();
  });

  it('host accepts names and IPs, not URLs', () => {
    expect(host().parse('postgres', prod)).toBe('postgres');
    expect(host().parse('10.0.0.5', prod)).toBe('10.0.0.5');
    expect(host().parse('http://postgres', prod)).toBeUndefined();
    expect(host().parse('postgres:5432', prod)).toBeUndefined();
  });

  it('filePath must be absolute in production', () => {
    expect(filePath().parse('/run/secrets/kek', prod)).toBe('/run/secrets/kek');
    expect(filePath().parse('.secrets/kek', prod)).toBeUndefined();
    expect(filePath().parse('.secrets/kek', dev)).toBe('.secrets/kek');
  });

  it('mailbox accepts an address or a named address', () => {
    expect(mailbox().parse('no-reply@acme.com', prod)).toBe('no-reply@acme.com');
    expect(mailbox().parse('Acme <no-reply@acme.com>', prod)).toBe('Acme <no-reply@acme.com>');
    expect(mailbox().parse('Acme <not an address>', prod)).toBeUndefined();
    expect(mailbox().parse('no-reply', prod)).toBeUndefined();
  });

  it('secretLines splits lines and enforces the minimum length', () => {
    const keys = secretLines(8);
    const parsed = keys.parse('aaaaaaaa\nbbbbbbbb', prod);
    expect(parsed?.map((key) => key.reveal())).toEqual(['aaaaaaaa', 'bbbbbbbb']);
    expect(keys.parse('aaaaaaaa\nshort', prod)).toBeUndefined();
    expect(keys.source).toBe('secret');
  });
});
