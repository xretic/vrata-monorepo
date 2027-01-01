// SPDX-License-Identifier: Apache-2.0
import type { Locale } from '@vrata/ui';
import ar from '../../../messages/ar.json';
import cs from '../../../messages/cs.json';
import de from '../../../messages/de.json';
import en from '../../../messages/en.json';
import es from '../../../messages/es.json';
import fr from '../../../messages/fr.json';
import hi from '../../../messages/hi.json';
import id from '../../../messages/id.json';
import it from '../../../messages/it.json';
import ja from '../../../messages/ja.json';
import ko from '../../../messages/ko.json';
import nl from '../../../messages/nl.json';
import pl from '../../../messages/pl.json';
import pt from '../../../messages/pt.json';
import ro from '../../../messages/ro.json';
import ru from '../../../messages/ru.json';
import tr from '../../../messages/tr.json';
import uk from '../../../messages/uk.json';
import vi from '../../../messages/vi.json';
import zh from '../../../messages/zh.json';

export type Messages = typeof en;

// English is the source; a translation that misses a key fails the type check here.
export const MESSAGES: Readonly<Record<Locale, Messages>> = {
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

declare module 'use-intl' {
	interface AppConfig {
		Locale: Locale;
		Messages: Messages;
	}
}
