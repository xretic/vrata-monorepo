// SPDX-License-Identifier: Apache-2.0
// The words of every e-mail in every language (B1.17, F1.16), one file for each. The realm's
// setting `locale` chooses the language.

import type { Locale } from '@vrata/contracts/realm-settings';
import type { Language } from './language.js';
import { ar } from './languages/ar.js';
import { cs } from './languages/cs.js';
import { de } from './languages/de.js';
import { en } from './languages/en.js';
import { es } from './languages/es.js';
import { fr } from './languages/fr.js';
import { hi } from './languages/hi.js';
import { id } from './languages/id.js';
import { it } from './languages/it.js';
import { ja } from './languages/ja.js';
import { ko } from './languages/ko.js';
import { nl } from './languages/nl.js';
import { pl } from './languages/pl.js';
import { pt } from './languages/pt.js';
import { ro } from './languages/ro.js';
import { ru } from './languages/ru.js';
import { tr } from './languages/tr.js';
import { uk } from './languages/uk.js';
import { vi } from './languages/vi.js';
import { zh } from './languages/zh.js';

export type { MailKind } from './language.js';

export const LANGUAGES: Readonly<Record<Locale, Language>> = {
	en,
	cs,
	de,
	es,
	fr,
	id,
	it,
	nl,
	pl,
	pt,
	ro,
	vi,
	tr,
	ru,
	uk,
	ar,
	hi,
	zh,
	ja,
	ko,
};
