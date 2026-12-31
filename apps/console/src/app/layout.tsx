// SPDX-License-Identifier: Apache-2.0
import { directionOf } from '@vrata/ui';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { fontVariables } from '../_app/fonts';
import { Providers } from '../_app/providers';
import { MESSAGES } from '../shared/i18n/messages';
import { getLocale, getTheme, getTranslator } from '../shared/i18n/server';
import '../_app/globals.css';

export async function generateMetadata(): Promise<Metadata> {
	const t = getTranslator(await getLocale());
	return {
		title: t('meta.title'),
		robots: { index: false, follow: false },
		referrer: 'no-referrer',
	};
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
	const [locale, theme, sent] = await Promise.all([getLocale(), getTheme(), headers()]);
	return (
		<html
			lang={locale}
			dir={directionOf(locale)}
			data-theme={theme === 'system' ? undefined : theme}
			className={fontVariables}
		>
			<body>
				<Providers
					locale={locale}
					messages={MESSAGES[locale]}
					nonce={sent.get('x-nonce') ?? undefined}
				>
					{children}
				</Providers>
			</body>
		</html>
	);
}
