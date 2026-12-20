// SPDX-License-Identifier: Apache-2.0
// Page language on the server (F0.4). Reading the cookie and headers makes every page dynamic,
// which the login pages need anyway (CSP nonces, no caching).
import { LOCALE_COOKIE, negotiateLocale, type Locale } from '@vrata/ui';
import { cookies, headers } from 'next/headers';
import { createTranslator } from 'use-intl/core';
import { MESSAGES } from './messages';

export async function getLocale(): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return negotiateLocale({
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerList.get('accept-language'),
  });
}

export function getTranslator(locale: Locale) {
  return createTranslator({ locale, messages: MESSAGES[locale] });
}
