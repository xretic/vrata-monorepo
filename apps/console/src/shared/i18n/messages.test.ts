// SPDX-License-Identifier: Apache-2.0
import { LOCALES } from '@vrata/ui';
import { describe, expect, it } from 'vitest';
import { MESSAGES } from './messages';

/** Every leaf as "path" → "{placeholders} and <tags>", so translations must keep them. */
function shape(node: unknown, path = ''): Record<string, string> {
  if (typeof node === 'string') {
    const names = [...node.matchAll(/\{(\w+)[,}]|<(\w+)>/g)].map((m) => m[1] ?? m[2] ?? '');
    return { [path]: [...new Set(names)].sort().join(' ') };
  }
  return Object.fromEntries(
    Object.entries(node as object).flatMap(([key, value]) =>
      Object.entries(shape(value, `${path}.${key}`)),
    ),
  );
}

describe('translations', () => {
  it.each(LOCALES)('%s has the same keys, placeholders and tags as English', (locale) => {
    expect(shape(MESSAGES[locale])).toEqual(shape(MESSAGES.en));
  });
});
