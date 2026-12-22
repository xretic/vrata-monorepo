// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { BLOCKED_IPV4, BLOCKED_IPV6, isPublicAddress } from './ranges.js';

describe('isPublicAddress', () => {
  it.each([
    ['0.0.0.0', '"this" network'],
    ['10.1.2.3', 'private 10/8'],
    ['100.64.0.1', 'CGNAT'],
    ['100.100.100.200', 'Alibaba metadata'],
    ['127.0.0.1', 'loopback'],
    ['127.255.255.254', 'loopback'],
    ['169.254.169.254', 'AWS/GCP/Azure metadata'],
    ['172.16.0.1', 'private 172.16/12'],
    ['172.31.255.255', 'private 172.16/12 (end)'],
    ['192.0.0.170', 'IETF protocol assignments'],
    ['192.0.2.1', 'TEST-NET-1'],
    ['192.88.99.1', '6to4 relay'],
    ['192.168.1.1', 'private 192.168/16'],
    ['198.18.0.1', 'benchmarking'],
    ['198.51.100.7', 'TEST-NET-2'],
    ['203.0.113.9', 'TEST-NET-3'],
    ['224.0.0.251', 'multicast (mDNS)'],
    ['239.255.255.250', 'multicast (SSDP)'],
    ['240.0.0.1', 'reserved'],
    ['255.255.255.255', 'broadcast'],
  ])('SEC-NET-01: blocks IPv4 %s (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    ['::', 'unspecified'],
    ['::1', 'loopback'],
    ['::ffff:127.0.0.1', 'IPv4-mapped loopback'],
    ['::ffff:169.254.169.254', 'IPv4-mapped metadata'],
    ['::ffff:7f00:1', 'IPv4-mapped loopback, hex form'],
    ['::127.0.0.1', 'IPv4-compatible (deprecated)'],
    ['64:ff9b::a9fe:a9fe', 'NAT64 of 169.254.169.254'],
    ['64:ff9b:1::1', 'local-use NAT64'],
    ['100::1', 'discard-only'],
    ['fc00::1', 'unique local'],
    ['fd00:ec2::254', 'AWS IMDS over IPv6'],
    ['fe80::1', 'link-local'],
    ['fec0::1', 'site-local (deprecated)'],
    ['ff02::1', 'multicast'],
    ['2001::1', 'Teredo'],
    ['2001:db8::1', 'documentation'],
    ['2002:7f00:1::1', '6to4 embedding 127.0.0.1'],
    ['3fff::1', 'documentation (RFC 9637)'],
  ])('SEC-NET-01: blocks IPv6 %s (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    '1.1.1.1',
    '8.8.8.8',
    '9.255.255.255',
    '11.0.0.0',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '192.167.255.255',
    '192.169.0.0',
    '223.255.255.255',
    '2606:4700:4700::1111',
    '2a00:1450:4001:82a::200e',
    '2001:4860:4860::8888',
  ])('allows public address %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each(['', 'localhost', 'example.com', '127.1', '0x7f.0.0.1', '::ffff:', '1.2.3.4.5'])(
    'SEC-NET-01: refuses %j because it is not a canonical IP literal',
    (value) => {
      expect(isPublicAddress(value)).toBe(false);
    },
  );

  it('blocks the first and last address of every listed range', () => {
    for (const { network, prefix } of BLOCKED_IPV4) {
      const start = network.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
      const end = start + 2 ** (32 - prefix) - 1;
      for (const value of [start, end]) {
        const address = [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256);
        expect(isPublicAddress(address.join('.'))).toBe(false);
      }
    }
    for (const { network } of BLOCKED_IPV6) expect(isPublicAddress(network)).toBe(false);
  });
});
