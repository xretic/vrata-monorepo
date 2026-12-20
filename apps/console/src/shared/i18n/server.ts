// SPDX-License-Identifier: Apache-2.0
// Language and theme on the server (F0.4), so the first HTML is already right. Reading the
// cookies makes every page dynamic, which an administrator's page must be anyway.
import {
  LOCALE_COOKIE,
  negotiateLocale,
  parseTheme,
  THEME_COOKIE,
  type Locale,
  type Theme,
} from '@vrata/ui';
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

export async function getTheme(): Promise<Theme> {
  return parseTheme((await cookies()).get(THEME_COOKIE)?.value);
}

export function getTranslator(locale: Locale) {
  return createTranslator({ locale, messages: MESSAGES[locale] });
}
