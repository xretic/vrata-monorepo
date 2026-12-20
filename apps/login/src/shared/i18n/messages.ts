// SPDX-License-Identifier: Apache-2.0
import type { Locale } from '@vrata/ui';
import cs from '../../../messages/cs.json';
import de from '../../../messages/de.json';
import en from '../../../messages/en.json';
import fr from '../../../messages/fr.json';
import uk from '../../../messages/uk.json';

export type Messages = typeof en;

// English is the source; a translation that misses a key fails the type check here.
export const MESSAGES: Readonly<Record<Locale, Messages>> = { en, de, fr, cs, uk };

declare module 'use-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
