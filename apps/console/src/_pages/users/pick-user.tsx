// SPDX-License-Identifier: Apache-2.0
'use client';

import { useTranslations } from 'use-intl';

export function PickUser() {
  const t = useTranslations('users');
  return (
    <>
      <h1>{t('pickTitle')}</h1>
      <p className="mt-2 text-muted-foreground">{t('pickText')}</p>
    </>
  );
}
