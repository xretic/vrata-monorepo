// SPDX-License-Identifier: Apache-2.0
import { LOCALES } from '@vrata/ui';
import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';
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

  it.each(LOCALES)('%s picks a plural form for 1, 3 and 15 characters', (locale) => {
    const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'newPassword' });
    const texts = [1, 3, 15].map((count) => t('left', { count }));
    expect(texts.every((text, index) => text.includes(String([1, 3, 15][index])))).toBe(true);
  });

  it('SEC-AUTH-03: the reset text never confirms that an account exists', () => {
    expect(MESSAGES.en.inbox.reset).toMatch(/^If /);
    expect(MESSAGES.de.inbox.reset).toMatch(/^Falls /);
    expect(MESSAGES.fr.inbox.reset).toMatch(/^Si /);
    expect(MESSAGES.uk.inbox.reset).toMatch(/^Якщо /);
    expect(MESSAGES.cs.inbox.reset).toMatch(/^Pokud /);
  });
});
