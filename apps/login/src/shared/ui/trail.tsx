// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  Breadcrumb,
  BreadcrumbItem,
  breadcrumbLinkClasses,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@vrata/ui';
import { useTranslations } from 'use-intl';

export interface TrailProps {
  readonly current: string;
  readonly onSignIn: () => void;
}

/** The way back to sign-in from a step beside it. The steps share one address, so it is a button. */
export function Trail({ current, onSignIn }: TrailProps) {
  const t = useTranslations('common');
  return (
    <Breadcrumb label={t('breadcrumb')} className="mb-4">
      <BreadcrumbItem>
        <button type="button" className={breadcrumbLinkClasses} onClick={onSignIn}>
          {t('signIn')}
        </button>
      </BreadcrumbItem>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        <BreadcrumbPage>{current}</BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  );
}
