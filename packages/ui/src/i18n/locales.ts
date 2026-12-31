// SPDX-License-Identifier: Apache-2.0
// Supported languages and how a page picks one (F0.4). Pure functions: the apps pass in what
// they read from the request.

/** In the order of the language menu. The e-mails have the same list (`@vrata/contracts`). */
export const LOCALES = [
	'en',
	'cs',
	'de',
	'es',
	'fr',
	'id',
	'it',
	'nl',
	'pl',
	'pt',
	'ro',
	'vi',
	'tr',
	'ru',
	'uk',
	'ar',
	'hi',
	'zh',
	'ja',
	'ko',
] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

/**
 * The visitor's own choice from the language menu. Not HttpOnly because the menu sets it in
 * the browser; it holds nothing secret, and the server accepts only a value from LOCALES.
 */
export const LOCALE_COOKIE = '__Host-vrata-locale';

/** Each language named in itself, as language menus do. */
export const LOCALE_NAMES: Readonly<Record<Locale, string>> = {
	en: 'English',
	cs: 'Čeština',
	de: 'Deutsch',
	es: 'Español',
	fr: 'Français',
	id: 'Bahasa Indonesia',
	it: 'Italiano',
	nl: 'Nederlands',
	pl: 'Polski',
	pt: 'Português (Brasil)',
	ro: 'Română',
	vi: 'Tiếng Việt',
	tr: 'Türkçe',
	ru: 'Русский',
	uk: 'Українська',
	ar: 'العربية',
	hi: 'हिन्दी',
	zh: '简体中文',
	ja: '日本語',
	ko: '한국어',
};

/** For the `dir` attribute of the page. */
export function directionOf(locale: Locale): 'ltr' | 'rtl' {
	return locale === 'ar' ? 'rtl' : 'ltr';
}

export function isLocale(value: unknown): value is Locale {
	return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** "uk-UA" → "uk"; anything we do not support → undefined. */
function matchTag(tag: string): Locale | undefined {
	const primary = tag.trim().toLowerCase().split('-')[0];
	return isLocale(primary) ? primary : undefined;
}

// Headers come from the network: bound the work done on them.
const MAX_HEADER_LENGTH = 1_024;
const MAX_ENTRIES = 32;

/**
 * Language tags from an Accept-Language header, most preferred first (RFC 9110, section
 * 12.5.4). Entries with q=0 or a malformed q are dropped; equal q keeps the header order.
 */
export function parseAcceptLanguage(header: string): string[] {
	return header
		.slice(0, MAX_HEADER_LENGTH)
		.split(',')
		.slice(0, MAX_ENTRIES)
		.map((entry, index) => {
			const [tag = '', ...params] = entry.split(';').map((part) => part.trim());
			const qParam = params.find((param) => param.toLowerCase().startsWith('q='));
			const q = qParam === undefined ? 1 : Number(qParam.slice(2));
			return { tag, q, index };
		})
		.filter(({ tag, q }) => tag !== '' && tag !== '*' && Number.isFinite(q) && q > 0 && q <= 1)
		.sort((a, b) => b.q - a.q || a.index - b.index)
		.map(({ tag }) => tag);
}

export interface LocaleSources {
	/** OIDC `ui_locales`: space-separated tags in order of preference, sent by the application. */
	readonly uiLocales?: string | null | undefined;
	/** Value of LOCALE_COOKIE. */
	readonly cookie?: string | null | undefined;
	/** The Accept-Language request header. */
	readonly acceptLanguage?: string | null | undefined;
}

/**
 * Picks the page language: `ui_locales` from the application, then the visitor's saved
 * choice, then the browser's languages, then English.
 */
export function negotiateLocale({ uiLocales, cookie, acceptLanguage }: LocaleSources): Locale {
	if (uiLocales) {
		for (const tag of uiLocales.slice(0, MAX_HEADER_LENGTH).split(' ').slice(0, MAX_ENTRIES)) {
			const locale = matchTag(tag);
			if (locale) return locale;
		}
	}
	if (isLocale(cookie)) return cookie;
	if (acceptLanguage) {
		for (const tag of parseAcceptLanguage(acceptLanguage)) {
			const locale = matchTag(tag);
			if (locale) return locale;
		}
	}
	return DEFAULT_LOCALE;
}
