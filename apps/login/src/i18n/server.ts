// SPDX-License-Identifier: Apache-2.0
// Page language on the server (F0.4). Reading the cookie and headers makes every page dynamic,
// which the login pages need anyway (CSP nonces, no caching).

import { LOCALE_COOKIE, negotiateLocale, type Locale } from '@vrata/ui';
import { cookies, headers } from 'next/headers';
import { createTranslator } from 'use-intl/core';
import cs from '../../messages/cs.json';
import en from '../../messages/en.json';
import ru from '../../messages/ru.json';
import uk from '../../messages/uk.json';

type Messages = typeof en;

// English is the source; a translation that misses a key fails the type check here.
const MESSAGES: Readonly<Record<Locale, Messages>> = { en, cs, uk, ru };

/**
 * The language for this request. Interaction pages pass the application's `ui_locales`
 * (from the interaction details, F1.1); other pages use the cookie and Accept-Language.
 */
export async function getLocale(uiLocales?: string): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return negotiateLocale({
    uiLocales,
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerList.get('accept-language'),
  });
}

export function getTranslator(locale: Locale) {
  return createTranslator({ locale, messages: MESSAGES[locale] });
}
