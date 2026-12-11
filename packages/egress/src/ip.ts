// SPDX-License-Identifier: Apache-2.0
// IP address literals as bytes. Only canonical spellings are accepted: dotted-decimal IPv4
// without leading zeros, and IPv6 as node:net validates it, without a zone ID. The WHATWG URL
// parser has already turned decimal, octal, hex and short IPv4 hosts into dotted decimal
// (policy.ts relies on that), so a non-canonical spelling here is never an address to allow.

import { isIPv4, isIPv6 } from 'node:net';

export interface IpAddress {
  readonly version: 4 | 6;
  /** 4 bytes for IPv4, 16 for IPv6, network order. */
  readonly bytes: Uint8Array;
}

export function parseIp(text: string): IpAddress | undefined {
  if (isIPv4(text)) return { version: 4, bytes: Uint8Array.from(text.split('.'), Number) };
  // A zone ID (`fe80::1%eth0`) names a local interface: never a destination we allow.
  if (isIPv6(text) && !text.includes('%')) return { version: 6, bytes: parseIpv6(text) };
  return undefined;
}

/** Expects a string that isIPv6 accepted: at most one `::`, optional dotted IPv4 tail. */
function parseIpv6(text: string): Uint8Array {
  const gap = text.indexOf('::');
  const before = groups(gap === -1 ? text : text.slice(0, gap));
  const after = groups(gap === -1 ? '' : text.slice(gap + 2));
  const words = [...before, ...Array<number>(8 - before.length - after.length).fill(0), ...after];
  return Uint8Array.from(words.flatMap((word) => [word >> 8, word & 0xff]));
}

/** 16-bit groups of one side of `::`; a dotted IPv4 tail counts as two groups. */
function groups(part: string): number[] {
  if (part === '') return [];
  return part.split(':').flatMap((piece) => {
    if (!piece.includes('.')) return [Number.parseInt(piece, 16)];
    const value = piece.split('.').reduce((sum, octet) => sum * 256 + Number(octet), 0);
    return [Math.floor(value / 0x10000), value % 0x10000];
  });
}
