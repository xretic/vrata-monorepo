// SPDX-License-Identifier: Apache-2.0
import { LOCALES } from '@vrata/contracts/realm-settings';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, type MailKind } from './messages.js';
import { renderHtml, renderText } from './render.js';

const KINDS = Object.keys(LANGUAGES.en.messages) as MailKind[];
const LINKS = new Set<MailKind>(['verify_email', 'reset_password', 'invitation']);
const url = 'https://auth.example.test/realms/acme/account/verify-email#token=abc';

describe('every mail in every language', () => {
	const all = LOCALES.flatMap((locale) => KINDS.map((kind) => [locale, kind] as const));

	it.each(all)('%s %s names the realm and has a link only if it needs one', (locale, kind) => {
		const language = LANGUAGES[locale];
		const message = language.messages[kind]({ realm: 'Acme Shop', when: 'WHEN' });
		expect(message.subject).toContain('Acme Shop');
		expect(message.paragraphs.join(' ')).toContain('Acme Shop');
		expect(message.action !== undefined).toBe(LINKS.has(kind));
		const { action, ...rest } = message;
		const content = {
			...rest,
			origin: language.fromSite('Acme Shop', 'acme'),
			language: locale,
			...(action === undefined
				? {}
				: { action: { label: action, url, fallback: language.fallback } }),
		};
		const html = renderHtml(content);
		expect(html).toContain(`<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`);
		// Nothing is loaded from anywhere, and the only address is the one-time link.
		expect(html).not.toMatch(/<(img|script|link|iframe)|url\(/i);
		const addresses = new Set(html.match(/https?:[^"<\s]+/g) ?? []);
		expect([...addresses]).toEqual(action === undefined ? [] : [url]);
		expect(renderText(content).includes(url)).toBe(action !== undefined);
		// A site cannot pass for the console, whatever it calls itself.
		expect(renderText(content)).toContain('(acme)');
		expect(html).toContain('(acme)');
	});

	it('says when a password changed, because the mail may arrive later', () => {
		for (const locale of LOCALES) {
			for (const kind of ['password_changed', 'mfa_enrolled'] as const) {
				const { paragraphs } = LANGUAGES[locale].messages[kind]({
					realm: 'R',
					when: 'WHEN',
				});
				expect(paragraphs.join(' ')).toContain('WHEN');
			}
		}
	});
});

describe('renderHtml', () => {
	it('writes the address from left to right in a mail that is not', () => {
		const html = renderHtml({
			language: 'ar',
			subject: 'S',
			paragraphs: [],
			action: { label: 'L', url, fallback: 'F' },
			closing: 'C',
			origin: 'O',
		});
		expect(html).toContain(`<span dir="ltr">${url}</span>`);
	});

	it('escapes every text, so a realm name cannot add markup', () => {
		const evil = `<a href='https://evil.test'>"&</a>`;
		const html = renderHtml({
			language: 'en',
			subject: evil,
			paragraphs: [evil],
			action: { label: evil, url, fallback: evil },
			closing: evil,
			origin: evil,
		});
		expect(html).not.toContain("<a href='https://evil.test");
		expect(
			html.match(/&lt;a href=&#39;https:\/\/evil\.test&#39;&gt;&quot;&amp;&lt;\/a&gt;/g),
		).toHaveLength(7);
	});
});
