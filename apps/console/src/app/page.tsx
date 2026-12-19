// SPDX-License-Identifier: Apache-2.0
// Console start page. The button starts the BFF sign-in once it exists (F1.9): the console
// redirects to the idp's system realm, so it never shows a password field of its own.

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  LocaleSwitcher,
  VrataMark,
} from '@vrata/ui';
import { getLocale, getTranslator } from '../i18n/server';

export default async function HomePage() {
  const locale = await getLocale();
  const t = getTranslator(locale);
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 pt-[12vh] pb-8">
      <VrataMark className="size-12 text-fg" />
      <h1 className="mt-6 text-center text-2xl font-light tracking-[-0.01em]">
        {t('home.heading')}
      </h1>

      <Card className="mt-6 w-full max-w-sm">
        <CardHeader>
          <CardTitle>{t('home.cardTitle')}</CardTitle>
          <CardDescription>{t('home.cardText')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button fullWidth size="lg" disabled aria-describedby="sign-in-soon">
            {t('home.signIn')}
          </Button>
          <p id="sign-in-soon" className="mt-2 text-center text-[13px] text-fg-muted">
            {t('home.signInSoon')}
          </p>
        </CardContent>
        <CardFooter className="justify-center text-center">{t('home.noAccount')}</CardFooter>
      </Card>

      <footer className="mt-auto flex flex-col items-center gap-2 pt-10 text-xs text-fg-muted">
        <LocaleSwitcher current={locale} label={t('common.language')} />
        <span>{t('common.footer')}</span>
      </footer>
    </main>
  );
}
