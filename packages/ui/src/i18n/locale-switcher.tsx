// SPDX-License-Identifier: Apache-2.0
'use client';

import { NativeSelect } from '../components/native-select.js';
import { savePreference } from '../lib/preference.js';
import { isLocale, LOCALE_COOKIE, LOCALE_NAMES, LOCALES, type Locale } from './locales.js';

export interface LocaleSwitcherProps {
  readonly current: Locale;
  /** Accessible name of the menu, already translated ("Language"). */
  readonly label: string;
  readonly bordered?: boolean | undefined;
}

/** Saves the language and reloads, so the server renders the page again in that language. */
export function LocaleSwitcher({ current, label, bordered }: LocaleSwitcherProps) {
  return (
    <NativeSelect
      aria-label={label}
      bordered={bordered}
      value={current}
      onChange={(event) => {
        const next = event.target.value;
        if (isLocale(next) && next !== current) savePreference(LOCALE_COOKIE, next);
      }}
    >
      {LOCALES.map((locale) => (
        <option key={locale} value={locale} lang={locale}>
          {LOCALE_NAMES[locale]}
        </option>
      ))}
    </NativeSelect>
  );
}
