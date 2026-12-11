// SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseIp } from './ip.js';

const bytesOf = (text: string) => Array.from(parseIp(text)?.bytes ?? []);

describe('parseIp', () => {
  it('parses dotted IPv4 into four bytes', () => {
    expect(parseIp('192.0.2.1')).toEqual({ version: 4, bytes: Uint8Array.from([192, 0, 2, 1]) });
  });

  it('parses every IPv6 spelling into sixteen bytes', () => {
    const loopback = [...Array<number>(15).fill(0), 1];
    expect(bytesOf('::1')).toEqual(loopback);
    expect(bytesOf('0:0:0:0:0:0:0:1')).toEqual(loopback);
    expect(bytesOf('::')).toEqual(Array<number>(16).fill(0));
    expect(bytesOf('2001:DB8::')).toEqual([0x20, 0x01, 0x0d, 0xb8, ...Array<number>(12).fill(0)]);
    expect(bytesOf('::ffff:127.0.0.1')).toEqual([
      ...Array<number>(10).fill(0),
      255,
      255,
      127,
      0,
      0,
      1,
    ]);
    expect(bytesOf('1:2:3:4:5:6:10.0.0.1')).toEqual([
      0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 10, 0, 0, 1,
    ]);
    expect(parseIp('::1')?.version).toBe(6);
  });

  it('returns undefined for anything else, zone IDs and non-canonical IPv4 included', () => {
    for (const text of [
      '',
      ' ',
      'example.com',
      '127.1',
      '010.0.0.1',
      '256.0.0.1',
      '1::2::3',
      'fe80::1%eth0',
      '[::1]',
    ]) {
      expect(parseIp(text), JSON.stringify(text)).toBeUndefined();
    }
  });

  it('round-trips random addresses in full and compressed spelling', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 16, maxLength: 16 }), (bytes) => {
        const groups = Array.from({ length: 8 }, (_, i) =>
          (((bytes[2 * i] ?? 0) << 8) | (bytes[2 * i + 1] ?? 0)).toString(16),
        );
        const full = groups.join(':');
        // The URL parser prints the canonical compressed form (RFC 5952).
        const compressed = new URL(`http://[${full}]/`).hostname.slice(1, -1);
        expect(bytesOf(full)).toEqual(Array.from(bytes));
        expect(bytesOf(compressed)).toEqual(Array.from(bytes));
      }),
    );
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 4, maxLength: 4 }), (bytes) => {
        expect(bytesOf(bytes.join('.'))).toEqual(Array.from(bytes));
      }),
    );
  });
});
