// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ClientResponse } from '@vrata/contracts/admin';
import { AddIcon, buttonClasses } from '@vrata/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { ClientList } from '../../entities/client';
import { newApplicationHref, sectionHref } from '../../shared/lib/links';
import { SplitView } from '../../shared/ui/split-view';
import { Trail } from '../../shared/ui/trail';

export interface ApplicationsLayoutProps {
  readonly realm: string;
  readonly clients: readonly ClientResponse[];
  readonly canWrite: boolean;
  readonly children: ReactNode;
}

export function ApplicationsLayout({
  realm,
  clients,
  canWrite,
  children,
}: ApplicationsLayoutProps) {
  const t = useTranslations();
  return (
    <SplitView
      label={t('nav.applications')}
      showLabel={t('applications.showList')}
      hideLabel={t('applications.hideList')}
      indexHref={sectionHref(realm, 'applications')}
      trail={<Trail realm={realm} section="applications" />}
      list={
        <>
          {canWrite && (
            <Link
              href={newApplicationHref(realm)}
              className={buttonClasses({ className: 'mb-5 w-full' })}
            >
              <AddIcon className="size-5" />
              {t('applications.add')}
            </Link>
          )}
          <ClientList realm={realm} clients={clients} />
        </>
      }
    >
      {children}
    </SplitView>
  );
}
