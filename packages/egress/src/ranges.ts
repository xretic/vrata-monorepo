// SPDX-License-Identifier: Apache-2.0
// Destinations the egress guard refuses (SEC-NET-01, threat model A14). Data only, one row per
// range with its reason; policy.test.ts has a test row for each. Sources: IANA IPv4 and IPv6
// Special-Purpose Address Registries (RFC 6890), RFC 4291, RFC 6052, RFC 9637; rows outside
// those registries cite the vendor's documentation.

export interface AddressRange {
  readonly cidr: string;
  readonly reason: string;
}

/** IPv4 ranges that are not globally reachable, plus multicast and reserved space. */
export const BLOCKED_IPV4: readonly AddressRange[] = [
  { cidr: '0.0.0.0/8', reason: '"this network" (RFC 791); 0.0.0.0 reaches the local host' },
  { cidr: '10.0.0.0/8', reason: 'private (RFC 1918)' },
  { cidr: '100.64.0.0/10', reason: 'shared/CGNAT (RFC 6598); Alibaba Cloud metadata' },
  { cidr: '127.0.0.0/8', reason: 'loopback (RFC 1122)' },
  {
    cidr: '168.63.129.16/32',
    reason:
      'Azure WireServer, a public address that reaches the platform agent API (Microsoft Learn: "What is IP address 168.63.129.16")',
  },
  { cidr: '169.254.0.0/16', reason: 'link-local (RFC 3927); AWS, GCP and Azure metadata' },
  { cidr: '172.16.0.0/12', reason: 'private (RFC 1918)' },
  { cidr: '192.0.0.0/24', reason: 'IETF protocol assignments (RFC 6890); Oracle Cloud metadata' },
  { cidr: '192.0.2.0/24', reason: 'documentation TEST-NET-1 (RFC 5737)' },
  { cidr: '192.88.99.0/24', reason: 'deprecated 6to4 relay anycast (RFC 7526)' },
  { cidr: '192.168.0.0/16', reason: 'private (RFC 1918)' },
  { cidr: '198.18.0.0/15', reason: 'benchmarking (RFC 2544)' },
  { cidr: '198.51.100.0/24', reason: 'documentation TEST-NET-2 (RFC 5737)' },
  { cidr: '203.0.113.0/24', reason: 'documentation TEST-NET-3 (RFC 5737)' },
  { cidr: '224.0.0.0/4', reason: 'multicast (RFC 5771)' },
  { cidr: '240.0.0.0/4', reason: 'reserved (RFC 1112) and limited broadcast' },
];

/**
 * IPv6 is an allow-list: only global unicast is reachable. Everything outside it is refused,
 * which covers ::, ::1, IPv4-mapped and -compatible forms, unique-local fc00::/7 (AWS metadata
 * fd00:ec2::254), link-local fe80::/10, multicast ff00::/8, discard 100::/64 and local-use
 * NAT64 64:ff9b:1::/48.
 */
export const IPV6_GLOBAL_UNICAST: AddressRange = {
  cidr: '2000::/3',
  reason: 'global unicast (RFC 4291)',
};

/** Parts of 2000::/3 that are still not ordinary internet destinations. */
export const BLOCKED_IPV6_GLOBAL: readonly AddressRange[] = [
  {
    cidr: '2001::/23',
    reason: 'IETF protocol assignments: Teredo, benchmarking, ORCHID (RFC 2928)',
  },
  { cidr: '2001:db8::/32', reason: 'documentation (RFC 3849)' },
  { cidr: '2002::/16', reason: '6to4, carries any IPv4 address (RFC 3056)' },
  { cidr: '3fff::/20', reason: 'documentation (RFC 9637)' },
];

/**
 * NAT64 well-known prefix (RFC 6052): IPv6-only networks reach IPv4 hosts through it. Its
 * last 32 bits are an IPv4 address, judged by BLOCKED_IPV4.
 */
export const NAT64_WELL_KNOWN: AddressRange = {
  cidr: '64:ff9b::/96',
  reason: 'NAT64 well-known prefix (RFC 6052)',
};
