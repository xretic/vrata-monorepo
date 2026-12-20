// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  Breadcrumb,
  BreadcrumbItem,
  breadcrumbLinkClasses,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@vrata/ui';
import Link from 'next/link';
import { useTranslations } from 'use-intl';
import { sectionHref, type Section } from '../lib/links';

export interface TrailProps {
  readonly realm: string;
  readonly section: Section;
  /** The open page inside the section; without it the section itself is open. */
  readonly page?: string | undefined;
}

/** Realm, section, page. The realm is text: it has no page of its own. */
export function Trail({ realm, section, page }: TrailProps) {
  const t = useTranslations();
  const name = t(`nav.${section}`);
  return (
    <Breadcrumb label={t('common.breadcrumb')} className="-mt-3 mb-3">
      <BreadcrumbItem>
        <span className="truncate max-sm:max-w-24">
          <span className="max-sm:sr-only">{t('common.realm')}: </span>
          <span className="font-mono">{realm}</span>
        </span>
      </BreadcrumbItem>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        {page === undefined ? (
          <BreadcrumbPage>{name}</BreadcrumbPage>
        ) : (
          <Link href={sectionHref(realm, section)} className={breadcrumbLinkClasses}>
            {name}
          </Link>
        )}
      </BreadcrumbItem>
      {page !== undefined && (
        <>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{page}</BreadcrumbPage>
          </BreadcrumbItem>
        </>
      )}
    </Breadcrumb>
  );
}
