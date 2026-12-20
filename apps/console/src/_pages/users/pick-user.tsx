// SPDX-License-Identifier: Apache-2.0
'use client';

import { IconTile, UsersIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export function PickUser() {
  const t = useTranslations('users');
  return (
    <>
      <IconTile icon={UsersIcon} tone="blue" size="lg" />
      <h1 className="mt-4">{t('pickTitle')}</h1>
      <p className="mt-2 text-muted-foreground">{t('pickText')}</p>
    </>
  );
}
