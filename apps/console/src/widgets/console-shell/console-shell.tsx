// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  ApplicationsIcon,
  AuditIcon,
  Avatar,
  Button,
  buttonClasses,
  LocaleSwitcher,
  Logo,
  NativeSelect,
  savePreference,
  SettingsIcon,
  THEME_COOKIE,
  THEMES,
  UsersIcon,
  type Icon,
  type Locale,
  type Theme,
} from '@vrata/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { SignOutButton } from '../../features/sign-out';
import { newApplicationHref, sectionHref, type Section } from '../../shared/lib/links';

const SECTIONS: readonly (readonly [Section, Icon])[] = [
  ['applications', ApplicationsIcon],
  ['users', UsersIcon],
  ['audit', AuditIcon],
];

export interface ConsoleShellProps {
  readonly realm: string;
  readonly locale: Locale;
  readonly theme: Theme;
  /** Who is signed in; `null` if their role may not read it. */
  readonly administrator: { readonly name: string | null; readonly email: string } | null;
  readonly children: ReactNode;
}

export function ConsoleShell({ realm, locale, theme, administrator, children }: ConsoleShellProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const isOpen = (section: Section) =>
    pathname.startsWith(sectionHref(realm, section)) ||
    (section === 'applications' && pathname === newApplicationHref(realm));
  const links = SECTIONS.map(([section, SectionIcon]) => (
    <Link
      key={section}
      href={sectionHref(realm, section)}
      aria-current={isOpen(section) ? 'page' : undefined}
      className={buttonClasses({
        variant: 'link',
        className:
          'mx-0 justify-start font-normal text-muted-foreground aria-[current]:bg-green-soft aria-[current]:font-medium aria-[current]:text-green-strong',
      })}
    >
      <SectionIcon aria-hidden="true" className="size-[18px] flex-none" />
      {t(`nav.${section}`)}
    </Link>
  ));
  return (
    <>
      <header className="flex min-h-[68px] items-center gap-x-6 border-b border-border px-5 py-3 lg:px-8">
        <Logo />
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {t('common.realm')}: <span className="font-mono text-foreground">{realm}</span>
        </span>
        <nav aria-label={t('common.sections')} className="flex gap-1 max-md:hidden">
          {links}
        </nav>
        <Button variant="outline" className="ml-auto" popoverTarget="console-menu">
          <SettingsIcon className="size-[18px] flex-none" />
          <span className="md:hidden">{t('common.menu')}</span>
          <span className="max-md:hidden">{t('common.settings')}</span>
        </Button>
        {/* The key closes the menu after a link is followed. */}
        <div
          key={pathname}
          id="console-menu"
          popover="auto"
          className="fixed inset-auto top-[68px] right-5 m-0 w-64 rounded-xl border border-border bg-background p-3 text-foreground shadow-lg"
        >
          <nav
            aria-label={t('common.sections')}
            className="mb-3 flex flex-col border-b border-border pb-3 md:hidden"
          >
            {links}
          </nav>
          {administrator !== null && (
            <div className="mb-3 flex items-center gap-3 text-sm">
              <Avatar id={administrator.email} name={administrator.name ?? administrator.email} />
              <div className="min-w-0 wrap-anywhere">
                {administrator.name !== null && <p className="font-medium">{administrator.name}</p>}
                <p className="text-muted-foreground">{administrator.email}</p>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <LocaleSwitcher bordered current={locale} label={t('common.language')} />
            <NativeSelect
              bordered
              aria-label={t('common.theme')}
              value={theme}
              onChange={(event) => {
                savePreference(THEME_COOKIE, event.target.value);
              }}
            >
              {THEMES.map((value) => (
                <option key={value} value={value}>
                  {t(`common.themes.${value}`)}
                </option>
              ))}
            </NativeSelect>
            <SignOutButton />
          </div>
        </div>
      </header>
      {children}
    </>
  );
}
