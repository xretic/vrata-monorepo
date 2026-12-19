// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { negotiateLocale, parseAcceptLanguage } from './locales.js';

describe('negotiateLocale', () => {
  it('prefers ui_locales from the application, then the cookie, then Accept-Language', () => {
    const all = { uiLocales: 'cs', cookie: 'ru', acceptLanguage: 'uk' };
    expect(negotiateLocale(all)).toBe('cs');
    expect(negotiateLocale({ ...all, uiLocales: undefined })).toBe('ru');
    expect(negotiateLocale({ acceptLanguage: 'uk' })).toBe('uk');
    expect(negotiateLocale({})).toBe('en');
  });

  it('takes the first supported tag of ui_locales and matches regional tags', () => {
    expect(negotiateLocale({ uiLocales: 'de-AT fr uk-UA ru' })).toBe('uk');
  });

  it('ignores a cookie that is not a supported locale', () => {
    expect(negotiateLocale({ cookie: '../../etc', acceptLanguage: 'ru-RU' })).toBe('ru');
  });

  it('falls back to English when nothing is supported', () => {
    expect(negotiateLocale({ uiLocales: 'de', acceptLanguage: 'fr-FR,de;q=0.8' })).toBe('en');
  });
});

describe('parseAcceptLanguage', () => {
  it('orders by q and keeps header order for equal q', () => {
    expect(parseAcceptLanguage('de;q=0.5, ru, cs;q=0.9, uk')).toEqual(['ru', 'uk', 'cs', 'de']);
  });

  it('drops q=0, malformed q, the wildcard and empty entries', () => {
    expect(parseAcceptLanguage('ru;q=0, cs;q=abc, *, , uk;q=1.5, en;q=0.1')).toEqual(['en']);
  });

  it('reads only the first entries of a huge header', () => {
    expect(parseAcceptLanguage(`${'de,'.repeat(10_000)}ru`)).not.toContain('ru');
  });
});
