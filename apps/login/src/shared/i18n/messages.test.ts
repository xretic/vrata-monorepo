// SPDX-License-Identifier: Apache-2.0
import { LOCALES, type Locale } from '@vrata/ui';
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
		const t = createTranslator({
			locale,
			messages: MESSAGES[locale],
			namespace: 'newPassword',
		});
		const texts = [1, 3, 15].map((count) => t('left', { count }));
		expect(texts.every((text, index) => text.includes(String([1, 3, 15][index])))).toBe(true);
	});

	it('SEC-AUTH-03: the reset text never confirms that an account exists', () => {
		// "If" in every language, before the text says that anything was sent.
		const conditions: Readonly<Record<Locale, RegExp>> = {
			en: /^If /,
			cs: /^Pokud /,
			de: /^Falls /,
			es: /^Si /,
			fr: /^Si /,
			id: /^Jika /,
			it: /^Se /,
			nl: /^Als /,
			pl: /^Jeśli /,
			pt: /^Se /,
			ro: /^Dacă /,
			vi: /^Nếu /,
			tr: /^\S+ adresine ait bir hesap varsa /,
			ru: /^Если /,
			uk: /^Якщо /,
			ar: /^إذا /,
			hi: /^अगर /,
			zh: /^如果 /,
			ja: /^\S+ のアカウントがある場合は、/,
			ko: /^\S+ 주소의 계정이 있다면 /,
		};
		for (const locale of LOCALES)
			expect(MESSAGES[locale].inbox.reset, locale).toMatch(conditions[locale]);
	});
});
