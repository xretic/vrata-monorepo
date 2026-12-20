// SPDX-License-Identifier: Apache-2.0
'use client';

import { useTranslations } from 'use-intl';

export function NoApplications() {
  const t = useTranslations('applications');
  return (
    <>
      <h1>{t('emptyTitle')}</h1>
      <p className="mt-2 text-muted-foreground">{t('emptyText')}</p>
    </>
  );
}
