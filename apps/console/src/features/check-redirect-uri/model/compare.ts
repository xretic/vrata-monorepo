// SPDX-License-Identifier: Apache-2.0
// Explains why a redirect URI was refused. The idp compares whole strings (SEC-PROT-03); this
// only shows the administrator where two of them part. It never decides anything.

export interface UriDifference {
  readonly reason: 'extraSlash' | 'extraTail' | 'missingTail' | 'letterCase' | 'character';
  /** What both addresses start with. */
  readonly common: string;
  /** What follows in each of them. */
  readonly sentRest: string;
  readonly savedRest: string;
  /** Number of the first different character, counted from 1. */
  readonly position: number;
}

export type UriComparison =
  | { readonly kind: 'empty' }
  | { readonly kind: 'match' }
  /** There is no saved address to compare with. */
  | { readonly kind: 'alone' }
  | { readonly kind: 'different'; readonly difference: UriDifference };

/** The first character as a person sees it, not half of a surrogate pair. */
export function firstCharacter(text: string): string {
  return Array.from(text)[0] ?? '';
}

function commonLength(a: string, b: string): number {
  const [left, right] = [Array.from(a), Array.from(b)];
  const end = left.findIndex((char, index) => char !== right[index]);
  return left.slice(0, end === -1 ? left.length : end).join('').length;
}

function reasonOf(sentRest: string, savedRest: string): UriDifference['reason'] {
  if (savedRest === '') return sentRest === '/' ? 'extraSlash' : 'extraTail';
  if (sentRest === '') return 'missingTail';
  return firstCharacter(sentRest).toLowerCase() === firstCharacter(savedRest).toLowerCase()
    ? 'letterCase'
    : 'character';
}

/** Compares with the saved address that shares the longest beginning. */
export function compareUri(sent: string, saved: readonly string[]): UriComparison {
  if (sent === '') return { kind: 'empty' };
  if (saved.includes(sent)) return { kind: 'match' };
  const closest = saved
    .filter((uri) => uri !== '')
    .map((uri) => ({ uri, length: commonLength(sent, uri) }))
    .sort((a, b) => b.length - a.length)[0];
  if (closest === undefined) return { kind: 'alone' };
  const common = sent.slice(0, closest.length);
  const sentRest = sent.slice(closest.length);
  const savedRest = closest.uri.slice(closest.length);
  return {
    kind: 'different',
    difference: {
      reason: reasonOf(sentRest, savedRest),
      common,
      sentRest,
      savedRest,
      position: Array.from(common).length + 1,
    },
  };
}
