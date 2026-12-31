// SPDX-License-Identifier: Apache-2.0
import { directionOf } from '@vrata/ui';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { fontVariables } from '../_app/fonts';
import { AppIntlProvider } from '../_app/intl-provider';
import { MESSAGES } from '../shared/i18n/messages';
import { getLocale, getTranslator } from '../shared/i18n/server';
import '../_app/globals.css';

export async function generateMetadata(): Promise<Metadata> {
	const t = getTranslator(await getLocale());
	return {
		title: t('meta.title'),
		// Auth pages are never indexed.
		robots: { index: false, follow: false },
		referrer: 'no-referrer',
	};
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
	const locale = await getLocale();
	return (
		<html lang={locale} dir={directionOf(locale)} className={fontVariables}>
			<body>
				<AppIntlProvider locale={locale} messages={MESSAGES[locale]}>
					{children}
				</AppIntlProvider>
			</body>
		</html>
	);
}
