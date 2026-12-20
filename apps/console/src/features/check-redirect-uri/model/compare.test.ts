// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { compareUri } from './compare';

const saved = ['https://a.example.com/cb', 'https://staging.a.example.com/cb'];

function reason(sent: string, list: readonly string[] = saved): string {
  const result = compareUri(sent, list);
  return result.kind === 'different' ? result.difference.reason : result.kind;
}

describe('compareUri', () => {
  it('SEC-PROT-03: only an identical string is a match', () => {
    expect(reason('https://a.example.com/cb')).toBe('match');
    expect(reason('https://a.example.com/cb/')).toBe('extraSlash');
    expect(reason('https://a.example.com/cb?x=1')).toBe('extraTail');
    expect(reason('https://a.example.com/c')).toBe('missingTail');
    expect(reason('https://a.example.com/Cb')).toBe('letterCase');
    expect(reason('http://a.example.com/cb')).toBe('character');
    expect(reason('https://A.example.com/cb')).toBe('letterCase');
  });

  it('has nothing to compare without input or saved addresses', () => {
    expect(reason('')).toBe('empty');
    expect(reason('https://a.example.com/cb', [])).toBe('alone');
    expect(reason('https://a.example.com/cb', [''])).toBe('alone');
  });

  it('picks the closest address and counts characters from 1', () => {
    expect(compareUri('https://staging.a.example.com/cB', saved)).toEqual({
      kind: 'different',
      difference: {
        reason: 'letterCase',
        common: 'https://staging.a.example.com/c',
        sentRest: 'B',
        savedRest: 'b',
        position: 32,
      },
    });
  });

  it('does not cut a character in half', () => {
    const result = compareUri('https://a.example/😀', ['https://a.example/😁']);
    expect(result.kind === 'different' && result.difference.common).toBe('https://a.example/');
  });
});
