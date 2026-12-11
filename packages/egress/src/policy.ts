// SPDX-License-Identifier: Apache-2.0
// Which destinations outbound HTTP may reach (SEC-NET-01). Pure functions, no I/O: the client
// (B1.5b) applies precheckUrl to the first URL and every redirect, and allPublic to every DNS
// answer at connect time. Not exported from the package: callers use the client, never these
// checks on their own (a precheck alone does not make a URL safe to fetch).

import { parseIp, type IpAddress } from './ip.js';
import {
  BLOCKED_IPV4,
  BLOCKED_IPV6_GLOBAL,
  IPV6_GLOBAL_UNICAST,
  NAT64_WELL_KNOWN,
  type AddressRange,
} from './ranges.js';

interface Prefix {
  readonly version: 4 | 6;
  readonly value: bigint;
  readonly length: number;
}

/**
 * Parses range data of one IP version; throws on a malformed row or a row of the other version
 * (it would never match), so a mistake in ranges.ts fails at startup, not silently.
 */
export function compileRanges(ranges: readonly AddressRange[], version: 4 | 6): readonly Prefix[] {
  return ranges.map((range) => compileRange(range, version));
}

function compileRange({ cidr }: AddressRange, version: 4 | 6): Prefix {
  const slash = cidr.indexOf('/');
  const ip = slash === -1 ? undefined : parseIp(cidr.slice(0, slash));
  const bits = cidr.slice(slash + 1);
  const length = /^\d{1,3}$/.test(bits) ? Number(bits) : Number.NaN;
  if (ip?.version !== version || !(length <= (version === 4 ? 32 : 128))) {
    throw new Error(`invalid range ${cidr}`);
  }
  const prefix: Prefix = { version, value: toBigInt(ip.bytes), length };
  // Host bits set (10.0.0.1/8) usually means a typo in the prefix length.
  if (!hasNoHostBits(prefix)) throw new Error(`invalid range ${cidr}`);
  return prefix;
}

const BLOCKED_V4 = compileRanges(BLOCKED_IPV4, 4);
const BLOCKED_V6 = compileRanges(BLOCKED_IPV6_GLOBAL, 6);
const GLOBAL_UNICAST = compileRange(IPV6_GLOBAL_UNICAST, 6);
const NAT64 = compileRange(NAT64_WELL_KNOWN, 6);

/** True only for a canonical IP literal that is an ordinary internet destination. */
export function isPublicAddress(text: string): boolean {
  const ip = parseIp(text);
  return ip !== undefined && isPublic(ip);
}

/** A DNS answer is used only if it is not empty and every address in it is public. */
export function allPublic(addresses: readonly string[]): boolean {
  return addresses.length > 0 && addresses.every(isPublicAddress);
}

function isPublic(ip: IpAddress): boolean {
  if (ip.version === 4) return !BLOCKED_V4.some((prefix) => inPrefix(ip, prefix));
  if (inPrefix(ip, NAT64)) return isPublic({ version: 4, bytes: ip.bytes.subarray(12) });
  return inPrefix(ip, GLOBAL_UNICAST) && !BLOCKED_V6.some((prefix) => inPrefix(ip, prefix));
}

/** Callers pass a prefix of the address's own version (isPublic keeps the lists apart). */
function inPrefix(ip: IpAddress, prefix: Prefix): boolean {
  const shift = hostBits(prefix);
  return toBigInt(ip.bytes) >> shift === prefix.value >> shift;
}

function hasNoHostBits(prefix: Prefix): boolean {
  const shift = hostBits(prefix);
  return (prefix.value >> shift) << shift === prefix.value;
}

function hostBits(prefix: Prefix): bigint {
  return BigInt((prefix.version === 4 ? 32 : 128) - prefix.length);
}

function toBigInt(bytes: Uint8Array): bigint {
  return bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);
}

export interface DestinationOptions {
  /** Hosts that may be reached over plain `http:` (development only, e.g. Mailpit). */
  readonly allowHttpHosts?: readonly string[];
  /**
   * Hosts whose private addresses are allowed (development and e2e only, e.g. the second
   * Vrata realm that stands in for Google). Exact names; never patterns.
   */
  readonly trustedPrivateHosts?: readonly string[];
}

interface Target {
  readonly url: URL;
  /** Host for the request, without IPv6 brackets. */
  readonly host: string;
  /** Listed in trustedPrivateHosts: the client skips the address checks for it. */
  readonly trusted: boolean;
}

/**
 * What a URL names. An `address` was judged here. A `name` was **not**: it is safe only once
 * its DNS answer has passed allPublic at connect time (the client does that), so a precheck
 * alone never makes a URL safe to fetch with another HTTP client.
 */
type Destination =
  | (Target & { readonly kind: 'address'; readonly address: IpAddress })
  | (Target & { readonly kind: 'name' });

type PrecheckError = 'invalid_url' | 'blocked_destination';

export type PrecheckResult =
  | { readonly ok: true; readonly destination: Destination }
  | { readonly ok: false; readonly error: PrecheckError };

/**
 * First half of the egress check, before any network access: scheme, credentials, IP
 * literals and localhost names. The second half (DNS answers, every redirect) is the client's.
 */
export function precheckUrl(input: string | URL, options: DestinationOptions = {}): PrecheckResult {
  const url = URL.parse(String(input));
  if (url?.username !== '' || url.password !== '') {
    return { ok: false, error: 'invalid_url' };
  }
  const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  const address = parseIp(host);
  const name = normalise(host);
  // `localhost..` or `.example.com`: not a name DNS should be asked about.
  if (address === undefined && name.split('.').includes('')) {
    return { ok: false, error: 'invalid_url' };
  }
  const httpAllowed = url.protocol === 'http:' && listed(options.allowHttpHosts, name);
  if (url.protocol !== 'https:' && !httpAllowed) return { ok: false, error: 'invalid_url' };

  const trusted = listed(options.trustedPrivateHosts, name);
  if (address !== undefined) {
    if (!trusted && !isPublic(address)) return { ok: false, error: 'blocked_destination' };
    return { ok: true, destination: { kind: 'address', url, host, address, trusted } };
  }
  // RFC 6761: localhost names always mean this machine, whatever DNS says.
  const local = name === 'localhost' || name.endsWith('.localhost');
  if (local && !trusted) return { ok: false, error: 'blocked_destination' };
  return { ok: true, destination: { kind: 'name', url, host, trusted } };
}

function listed(hosts: readonly string[] | undefined, name: string): boolean {
  return hosts?.some((host) => normalise(host) === name) ?? false;
}

/** Lower case, one trailing dot removed: `Auth.Localhost.` and `auth.localhost` are one host. */
function normalise(host: string): string {
  return host.toLowerCase().replace(/\.$/, '');
}
