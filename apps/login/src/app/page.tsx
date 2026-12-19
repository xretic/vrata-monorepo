// SPDX-License-Identifier: Apache-2.0
// The bare auth host (https://auth.example.com/). People land here only by typing the address;
// applications always send them to /realms/{realm}/….

import {
  Card,
  CardContent,
  CardDescription,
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
        <CardContent className="pt-4">
          <p className="rounded-ui border border-border-muted bg-subtle px-3 py-2 text-[13px] text-fg-muted">
            {t.rich('home.hint', {
              code: (chunks) => <code className="text-fg">{chunks}</code>,
            })}
          </p>
        </CardContent>
      </Card>

      <footer className="mt-auto flex flex-col items-center gap-2 pt-10 text-xs text-fg-muted">
        <LocaleSwitcher current={locale} label={t('common.language')} />
        <span>{t('common.footer')}</span>
      </footer>
    </main>
  );
}
