// SPDX-License-Identifier: Apache-2.0
// Destinations the egress guard never connects to (SEC-NET-01). Data only: one entry per range,
// each with a test in ranges.test.ts. Sources: IANA IPv4/IPv6 Special-Purpose Address
// Registries (RFC 6890 and updates) plus cloud metadata endpoints.

import { BlockList, isIPv4, isIPv6 } from 'node:net';

interface Range {
  readonly network: string;
  readonly prefix: number;
  readonly why: string;
}

export const BLOCKED_IPV4: readonly Range[] = Object.freeze([
  { network: '0.0.0.0', prefix: 8, why: '"this" network' },
  { network: '10.0.0.0', prefix: 8, why: 'private (RFC 1918)' },
  { network: '100.64.0.0', prefix: 10, why: 'carrier-grade NAT, incl. Alibaba metadata' },
  { network: '127.0.0.0', prefix: 8, why: 'loopback' },
  {
    network: '168.63.129.16',
    prefix: 32,
    why: 'Azure WireServer: a public address that reaches the platform agent API',
  },
  { network: '169.254.0.0', prefix: 16, why: 'link-local, incl. AWS/GCP/Azure metadata' },
  { network: '172.16.0.0', prefix: 12, why: 'private (RFC 1918)' },
  { network: '192.0.0.0', prefix: 24, why: 'IETF protocol assignments' },
  { network: '192.0.2.0', prefix: 24, why: 'documentation (TEST-NET-1)' },
  { network: '192.88.99.0', prefix: 24, why: '6to4 relay anycast (deprecated)' },
  { network: '192.168.0.0', prefix: 16, why: 'private (RFC 1918)' },
  { network: '198.18.0.0', prefix: 15, why: 'benchmarking' },
  { network: '198.51.100.0', prefix: 24, why: 'documentation (TEST-NET-2)' },
  { network: '203.0.113.0', prefix: 24, why: 'documentation (TEST-NET-3)' },
  { network: '224.0.0.0', prefix: 4, why: 'multicast' },
  { network: '240.0.0.0', prefix: 4, why: 'reserved, incl. limited broadcast' },
]);

/**
 * IPv6 is allowed only inside global unicast 2000::/3 (everything else, including ::1, ::,
 * IPv4-mapped ::ffff:0:0/96, NAT64 64:ff9b::/96, fc00::/7, fe80::/10 and ff00::/8, lies
 * outside it). Inside 2000::/3 these ranges are still blocked.
 */
const IPV6_ALLOWED_SPACE: Range = Object.freeze({
  network: '2000::',
  prefix: 3,
  why: 'global unicast',
});

export const BLOCKED_IPV6: readonly Range[] = Object.freeze([
  { network: '2001::', prefix: 23, why: 'IETF protocol assignments, incl. Teredo 2001::/32' },
  { network: '2001:db8::', prefix: 32, why: 'documentation' },
  { network: '2002::', prefix: 16, why: '6to4: embeds an IPv4 address' },
  { network: '3fff::', prefix: 20, why: 'documentation (RFC 9637)' },
]);

function blockList(ranges: readonly Range[], type: 'ipv4' | 'ipv6'): BlockList {
  const list = new BlockList();
  for (const range of ranges) list.addSubnet(range.network, range.prefix, type);
  return list;
}

const blockedV4 = blockList(BLOCKED_IPV4, 'ipv4');
const blockedV6 = blockList(BLOCKED_IPV6, 'ipv6');
const allowedV6 = blockList([IPV6_ALLOWED_SPACE], 'ipv6');

/**
 * True when `address` (an IP literal) may be connected to. Anything that is not a valid IPv4 or
 * IPv6 literal is refused.
 */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return !blockedV4.check(address, 'ipv4');
  if (isIPv6(address)) {
    return allowedV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
  }
  return false;
}
