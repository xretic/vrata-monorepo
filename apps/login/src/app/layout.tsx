// SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getLocale, getTranslator } from '../i18n/server';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = getTranslator(await getLocale());
  return {
    title: t('meta.title'),
    // Auth pages are never indexed.
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
