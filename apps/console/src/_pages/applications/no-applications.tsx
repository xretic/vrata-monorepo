// SPDX-License-Identifier: Apache-2.0
'use client';

import { ApplicationsIcon, IconTile } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export function NoApplications() {
  const t = useTranslations('applications');
  return (
    <>
      <IconTile icon={ApplicationsIcon} size="lg" />
      <h1 className="mt-4">{t('emptyTitle')}</h1>
      <p className="mt-2 text-muted-foreground">{t('emptyText')}</p>
    </>
  );
}
