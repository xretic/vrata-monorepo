// SPDX-License-Identifier: Apache-2.0
import { LOCALES } from '@vrata/contracts/realm-settings';
import { describe, expect, it } from 'vitest';
import { MAIL_LANGUAGES, newOrganizationSchema, suggestSlug } from './form';

describe('new organization', () => {
	it.each([
		['Acme Shop, s.r.o.', 'acme-shop-s-r-o'],
		['  Žluťoučký kůň ', 'zlutoucky-kun'],
		['Крамниця', ''],
		['a'.repeat(31) + ' b', 'a'.repeat(31)],
	])('suggests a short name for %s', (name, slug) => {
		expect(suggestSlug(name)).toBe(slug);
	});

	it('refuses a reserved short name and one that looks like nothing', () => {
		const valid = {
			displayName: 'Acme',
			slug: 'acme',
			locale: 'en',
			registrationEnabled: true,
		};
		expect(newOrganizationSchema.safeParse(valid).success).toBe(true);
		for (const wrong of [
			{ slug: 'system' },
			{ slug: 'a' },
			{ slug: 'A b' },
			{ displayName: ' ' },
		])
			expect(newOrganizationSchema.safeParse({ ...valid, ...wrong }).success).toBe(false);
	});

	it('names every language of the e-mails', () => {
		expect(Object.keys(MAIL_LANGUAGES).sort()).toEqual([...LOCALES].sort());
	});
});
