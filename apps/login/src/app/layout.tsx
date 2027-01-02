// SPDX-License-Identifier: Apache-2.0
import { directionOf } from '@vrata/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { fontVariables } from '../_app/fonts';
import { AppIntlProvider } from '../_app/intl-provider';
import { getLegalSettings } from '../server/legal';
import { MESSAGES } from '../shared/i18n/messages';
import { getLocale, getTranslator } from '../shared/i18n/server';
import { COOKIE_NOTICE_COOKIE, legalLinks } from '../shared/lib/legal';
import { LegalProvider } from '../shared/ui/legal';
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
	const showNotice = !(await cookies()).has(COOKIE_NOTICE_COOKIE);
	return (
		<html lang={locale} dir={directionOf(locale)} className={fontVariables}>
			<body>
				<AppIntlProvider locale={locale} messages={MESSAGES[locale]}>
					<LegalProvider links={legalLinks(getLegalSettings())} showNotice={showNotice}>
						{children}
					</LegalProvider>
				</AppIntlProvider>
			</body>
		</html>
	);
}
