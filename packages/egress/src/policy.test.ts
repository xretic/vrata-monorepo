// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allPublic, compileRanges, isPublicAddress, precheckUrl } from './policy.js';
import { BLOCKED_IPV4, BLOCKED_IPV6_GLOBAL } from './ranges.js';

// One row per range in ranges.ts: its first and last address must be refused. The coverage
// test below fails when a range is added without a row here (AGENTS.md: a test per range).
const IPV4_ROWS: readonly (readonly [string, string, string])[] = [
  ['0.0.0.0/8', '0.0.0.0', '0.255.255.255'],
  ['10.0.0.0/8', '10.0.0.0', '10.255.255.255'],
  ['100.64.0.0/10', '100.64.0.0', '100.127.255.255'],
  ['127.0.0.0/8', '127.0.0.0', '127.255.255.255'],
  ['168.63.129.16/32', '168.63.129.16', '168.63.129.16'],
  ['169.254.0.0/16', '169.254.0.0', '169.254.255.255'],
  ['172.16.0.0/12', '172.16.0.0', '172.31.255.255'],
  ['192.0.0.0/24', '192.0.0.0', '192.0.0.255'],
  ['192.0.2.0/24', '192.0.2.0', '192.0.2.255'],
  ['192.88.99.0/24', '192.88.99.0', '192.88.99.255'],
  ['192.168.0.0/16', '192.168.0.0', '192.168.255.255'],
  ['198.18.0.0/15', '198.18.0.0', '198.19.255.255'],
  ['198.51.100.0/24', '198.51.100.0', '198.51.100.255'],
  ['203.0.113.0/24', '203.0.113.0', '203.0.113.255'],
  ['224.0.0.0/4', '224.0.0.0', '239.255.255.255'],
  ['240.0.0.0/4', '240.0.0.0', '255.255.255.255'],
];

const IPV6_ROWS: readonly (readonly [string, string, string])[] = [
  ['2001::/23', '2001::', '2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff'],
  ['2001:db8::/32', '2001:db8::', '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff'],
  ['2002::/16', '2002::', '2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff'],
  ['3fff::/20', '3fff::', '3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff'],
];

// Public neighbours of the ranges above: an off-by-one in a prefix length shows up here.
const PUBLIC = [
  '1.1.1.1',
  '8.8.8.8',
  '9.255.255.255',
  '11.0.0.0',
  '100.63.255.255',
  '100.128.0.0',
  '126.255.255.255',
  '128.0.0.0',
  '169.253.255.255',
  '169.255.0.0',
  '172.15.255.255',
  '172.32.0.0',
  '168.63.129.15',
  '168.63.129.17',
  '192.88.98.255',
  '192.88.100.0',
  '198.51.99.255',
  '198.51.101.0',
  '203.0.112.255',
  '203.0.114.0',
  '192.0.1.0',
  '192.167.255.255',
  '192.169.0.0',
  '198.17.255.255',
  '198.20.0.0',
  '223.255.255.255',
  '2001:200::',
  '2001:4860:4860::8888',
  '2001:db9::',
  '2003::1',
  '2606:4700:4700::1111',
  '2a00:1450:4001:80b::200e',
  '3ffe::1',
  '3fff:1000::',
];

describe('isPublicAddress', () => {
  it('SEC-NET-01: has a test row for every blocked range in ranges.ts', () => {
    expect(IPV4_ROWS.map(([cidr]) => cidr)).toEqual(BLOCKED_IPV4.map((range) => range.cidr));
    expect(IPV6_ROWS.map(([cidr]) => cidr)).toEqual(BLOCKED_IPV6_GLOBAL.map((range) => range.cidr));
  });

  it.each([...IPV4_ROWS, ...IPV6_ROWS])(
    'SEC-NET-01: refuses %s (first and last address)',
    (_cidr, first, last) => {
      expect(isPublicAddress(first)).toBe(false);
      expect(isPublicAddress(last)).toBe(false);
    },
  );

  it('SEC-NET-01: refuses loopback, metadata and every IPv6 address outside 2000::/3', () => {
    for (const address of [
      '127.0.0.1',
      '169.254.169.254', // AWS, GCP, Azure metadata
      '100.100.100.200', // Alibaba Cloud metadata
      '192.0.0.192', // Oracle Cloud metadata
      '::',
      '::1',
      '::ffff:127.0.0.1', // IPv4-mapped
      '::ffff:8.8.8.8', // IPv4-mapped, even with a public IPv4
      '::127.0.0.1', // IPv4-compatible (deprecated)
      '100::1', // discard-only
      '64:ff9b:1::1', // local-use NAT64
      'fc00::1',
      'fd00::1',
      'fd00:ec2::254', // AWS metadata over IPv6
      'fe80::1',
      'febf:ffff::1',
      'ff02::1',
      '1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
      '4000::1',
      'e000::1',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it('allows globally routable unicast addresses', () => {
    for (const address of PUBLIC) expect(isPublicAddress(address), address).toBe(true);
  });

  it('SEC-NET-01: judges NAT64 (64:ff9b::/96) by the IPv4 address it carries', () => {
    expect(isPublicAddress('64:ff9b::808:808')).toBe(true);
    expect(isPublicAddress('64:ff9b::7f00:1')).toBe(false);
    expect(isPublicAddress('64:ff9b::a9fe:a9fe')).toBe(false);
    expect(isPublicAddress('64:ff9b::10.0.0.1')).toBe(false);
    // Outside the /96: not NAT64, outside 2000::/3, refused.
    expect(isPublicAddress('64:ff9b:0:0:1::808:808')).toBe(false);

    fc.assert(
      fc.property(fc.uint8Array({ minLength: 4, maxLength: 4 }), (bytes) => {
        const ipv4 = bytes.join('.');
        expect(isPublicAddress(`64:ff9b::${ipv4}`)).toBe(isPublicAddress(ipv4));
      }),
    );
  });

  it('SEC-NET-01: refuses anything that is not a plain IP address', () => {
    for (const text of [
      '',
      'localhost',
      '127.1',
      '0x7f.0.0.1',
      'fe80::1%eth0',
      '[::1]',
      '1.2.3.4 ',
    ]) {
      expect(isPublicAddress(text), JSON.stringify(text)).toBe(false);
    }
  });
});

describe('allPublic', () => {
  it('SEC-NET-01: refuses a DNS answer if any address is not public, or if it is empty', () => {
    expect(allPublic(['8.8.8.8', '2606:4700:4700::1111'])).toBe(true);
    expect(allPublic(['8.8.8.8', '10.0.0.1'])).toBe(false);
    expect(allPublic([])).toBe(false);
  });
});

describe('precheckUrl', () => {
  const blocked = { ok: false, error: 'blocked_destination' };
  const invalid = { ok: false, error: 'invalid_url' };

  it('SEC-NET-01: refuses decimal, octal, hex and short IPv4 forms of internal addresses', () => {
    for (const url of [
      'https://2130706433/',
      'https://017700000001/',
      'https://0x7f.1/',
      'https://0177.0.0.1/',
      'https://127.1/',
      'https://0/',
      'https://127.0.0.1./',
      'https://%31%32%37.0.0.1/',
      'https://①②⑦.0.0.1/',
      'https://0xa9.0xfe.0xa9.0xfe/latest/meta-data/',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://[0:0:0:0:0:ffff:7f00:1]/',
      'https://[fd00:ec2::254]/',
      'https://[64:ff9b::169.254.169.254]/',
    ]) {
      expect(precheckUrl(url), url).toEqual(blocked);
    }
  });

  it('SEC-NET-01: refuses localhost names without asking DNS', () => {
    for (const url of ['https://localhost/', 'https://LOCALHOST./', 'https://app.localhost/x']) {
      expect(precheckUrl(url), url).toEqual(blocked);
    }
  });

  it('accepts https URLs with a domain or a public IP, and returns the host to connect to', () => {
    const named = precheckUrl('https://Login.Example.com:8443/a?b=c');
    expect(named).toMatchObject({
      ok: true,
      // A name is not judged yet: only its DNS answer, at connect time, makes it safe.
      destination: { kind: 'name', host: 'login.example.com', trusted: false },
    });

    const literal = precheckUrl(new URL('https://[2606:4700:4700::1111]/'));
    expect(literal).toMatchObject({
      ok: true,
      destination: { kind: 'address', host: '2606:4700:4700::1111', trusted: false },
    });
    expect(
      literal.ok && literal.destination.kind === 'address' && literal.destination.address.version,
    ).toBe(6);
  });

  it('SEC-NET-01: refuses other schemes, credentials, empty labels and unparsable input', () => {
    for (const url of [
      'http://example.com/',
      'ftp://example.com/',
      'file:///etc/passwd',
      'data:text/html,x',
      'mailto:admin@example.com',
      'https://user:secret@example.com/',
      'https://user@example.com/',
      'https://localhost../',
      'https://a.localhost../',
      'https://example.com../',
      'https://a..example.com/',
      'not a url',
      '',
    ]) {
      expect(precheckUrl(url), url).toEqual(invalid);
    }
  });

  it('SEC-NET-01: allows http and private destinations only for exactly listed hosts', () => {
    const options = {
      allowHttpHosts: ['Mail.localhost.'],
      trustedPrivateHosts: ['auth.localhost', 'mail.localhost', '10.213.0.10'],
    };
    expect(precheckUrl('http://mail.localhost/api', options)).toMatchObject({
      ok: true,
      destination: { host: 'mail.localhost', trusted: true },
    });
    expect(precheckUrl('https://auth.localhost/realms/x', options)).toMatchObject({
      ok: true,
      destination: { trusted: true },
    });
    expect(precheckUrl('https://10.213.0.10/', options)).toMatchObject({ ok: true });
    // Listed for https only: http stays refused. Not listed: private stays refused.
    expect(precheckUrl('http://auth.localhost/', options)).toEqual(invalid);
    expect(precheckUrl('https://10.213.0.11/', options)).toEqual(blocked);
    expect(precheckUrl('https://other.localhost/', options)).toEqual(blocked);
    // Exact names only: no suffix, prefix or superstring match.
    expect(precheckUrl('https://xauth.localhost/', options)).toEqual(blocked);
    expect(precheckUrl('https://auth.localhost.example.com/', options)).toMatchObject({
      ok: true,
      destination: { kind: 'name', trusted: false },
    });
  });
});

describe('compileRanges', () => {
  it('SEC-NET-01: rejects a malformed range or one of the wrong IP version at startup', () => {
    const compile = (cidr: string, version: 4 | 6) => () =>
      compileRanges([{ cidr, reason: 'test' }], version);

    for (const cidr of ['10.0.0.0', '10.0.0.0/33', '10.0.0.0/x', 'nope/8', '10.0.0.1/8']) {
      expect(compile(cidr, 4), cidr).toThrow(/invalid range/);
    }
    expect(compile('::/129', 6)).toThrow(/invalid range/);
    // A row in the wrong list would compile and then never match.
    expect(compile('2000::/3', 4)).toThrow(/invalid range/);
    expect(compile('0.0.0.0/8', 6)).toThrow(/invalid range/);
    expect(compile('10.0.0.0/8', 4)()).toHaveLength(1);
  });
});
