// SPDX-License-Identifier: Apache-2.0
'use client';

import { useId } from 'react';
import { cn } from '../lib/cn.js';
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, isLocale, type Locale } from './locales.js';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export interface LocaleSwitcherProps {
  readonly current: Locale;
  /** Accessible name of the menu, already translated ("Language"). */
  readonly label: string;
  readonly className?: string | undefined;
}

/**
 * The language menu. It saves the choice in LOCALE_COOKIE and reloads, so the server renders
 * the page again in that language; nothing else about the page changes.
 */
export function LocaleSwitcher({ current, label, className }: LocaleSwitcherProps) {
  const id = useId();
  return (
    <span className={cn('relative inline-flex items-center', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        aria-hidden="true"
        className="pointer-events-none absolute left-2 size-3.5 text-fg-muted"
      >
        <circle cx="8" cy="8" r="6.25" />
        <path d="M1.75 8h12.5M8 1.75c1.75 1.9 2.5 4 2.5 6.25S9.75 12.35 8 14.25C6.25 12.35 5.5 10.25 5.5 8S6.25 3.65 8 1.75Z" />
      </svg>
      <select
        id={id}
        value={current}
        onChange={(event) => {
          const next = event.target.value;
          if (!isLocale(next) || next === current) return;
          document.cookie = `${LOCALE_COOKIE}=${next}; Path=/; Max-Age=${String(ONE_YEAR_SECONDS)}; SameSite=Lax; Secure`;
          window.location.reload();
        }}
        className="h-7 cursor-pointer appearance-none rounded-ui border border-transparent bg-transparent pr-2 pl-7 text-xs text-fg-muted transition-colors hover:border-border hover:text-fg"
      >
        {LOCALES.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {LOCALE_NAMES[locale]}
          </option>
        ))}
      </select>
    </span>
  );
}
