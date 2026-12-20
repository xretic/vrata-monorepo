// SPDX-License-Identifier: Apache-2.0
'use client';

import { GateLeaf, LocaleSwitcher, type GateOpening } from '@vrata/ui';
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

export interface GateLayoutProps {
  readonly open?: GateOpening | undefined;
  readonly children: ReactNode;
}

/** The gate leaf and the way past it. Every login page is drawn inside this. */
export function GateLayout({ open, children }: GateLayoutProps) {
  const t = useTranslations('common');
  return (
    <div className="flex min-h-dvh flex-col overflow-hidden md:flex-row">
      <GateLeaf open={open} />
      <div className="flex min-w-0 flex-1 flex-col px-6 py-6 lg:px-18">
        <main className="mx-auto mb-auto w-full max-w-100 py-6 md:my-auto md:py-8">{children}</main>
        <footer className="flex items-center justify-between gap-4">
          <span className="font-semibold">Vrata</span>
          <LocaleSwitcher current={useLocale()} label={t('language')} />
        </footer>
      </div>
    </div>
  );
}
