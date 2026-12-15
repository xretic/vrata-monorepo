// SPDX-License-Identifier: Apache-2.0
import { performance } from 'node:perf_hooks';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { blocklistKey, createBlocklist, parseBlocklist } from './blocklist.js';

describe('parseBlocklist', () => {
  it('normalises, lower-cases, sorts and de-duplicates entries', () => {
    const list = parseBlocklist('Qwerty\r\n\nqwerty\n  ＡＢＣ  \nabc\nzzz\n');
    expect(list.size).toBe(3);
    for (const entry of ['qwerty', 'QWERTY', 'abc', 'zzz']) expect(list.has(entry)).toBe(true);
    expect(list.has('abcd')).toBe(false);
  });

  it('is empty for an empty file', () => {
    expect(parseBlocklist('\n\n').size).toBe(0);
    expect(parseBlocklist('').has('')).toBe(false);
  });
});

describe('createBlocklist', () => {
  it('finds exactly the entries it holds (binary search agrees with a Set)', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.stringMatching(/^[a-z0-9]{1,12}$/), { maxLength: 200 }),
        fc.array(fc.stringMatching(/^[a-z0-9]{1,12}$/), { maxLength: 50 }),
        (entries, probes) => {
          const sorted = [...entries].sort();
          const list = createBlocklist(sorted);
          const set = new Set(sorted);
          for (const probe of [...probes, ...sorted]) expect(list.has(probe)).toBe(set.has(probe));
        },
      ),
    );
  });

  it('finds the first and last entries', () => {
    const list = createBlocklist(['a', 'b', 'c', 'd']);
    expect(list.has('a')).toBe(true);
    expect(list.has('d')).toBe(true);
    expect(list.has('0')).toBe(false);
    expect(list.has('e')).toBe(false);
  });

  it.each([
    ['unsorted', ['b', 'a'], 'createBlocklist: entry 2 is not strictly ascending'],
    ['duplicate', ['a', 'a'], 'createBlocklist: entry 2 is not strictly ascending'],
    ['upper case', ['A'], 'createBlocklist: entry 1 is not in key form'],
    ['not NFKC', ['ｂ'], 'createBlocklist: entry 1 is not in key form'],
    ['empty entry', [''], 'createBlocklist: entry 1 is not in key form'],
  ])('refuses a list that is %s', (_name, entries, message) => {
    expect(() => createBlocklist(entries)).toThrow(new TypeError(message));
  });

  it('is frozen', () => {
    expect(Object.isFrozen(createBlocklist(['a']))).toBe(true);
  });

  it('looks up 100 000 entries in well under 1 ms', () => {
    const entries = Array.from(
      { length: 100_000 },
      (_, index) => `pw${index.toString(36).padStart(6, '0')}`,
    );
    const list = createBlocklist(entries);
    const probes = ['pw000000', 'pw0255s', 'pw00255r', 'missing-entry', 'zzzzzz'];
    const start = performance.now();
    for (let round = 0; round < 1_000; round += 1) {
      for (const probe of probes) list.has(probe);
    }
    const perLookupMs = (performance.now() - start) / (1_000 * probes.length);
    expect(perLookupMs).toBeLessThan(1);
    expect(list.has('pw00255r')).toBe(true);
  });
});

describe('blocklistKey', () => {
  it('lower-cases', () => {
    expect(blocklistKey('PassWord')).toBe('password');
  });
});
