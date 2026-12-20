// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { Screen } from './screen';

export interface CheckInboxProps {
  readonly after: 'signUp' | 'reset';
  readonly email: string;
  readonly onOtherEmail: () => void;
}

/** The same page whether or not the address has an account (SEC-AUTH-03). */
export function CheckInbox({ after, email, onOtherEmail }: CheckInboxProps) {
  const t = useTranslations('inbox');
  return (
    <Screen
      announce
      title={t('title')}
      text={t.rich(after, {
        email,
        mail: (chunks) => (
          <strong className="font-medium wrap-anywhere text-foreground">{chunks}</strong>
        ),
      })}
    >
      <p className="-mt-4 text-muted-foreground">{t('help')}</p>
      <Button size="lg" variant="outline" onClick={onOtherEmail}>
        {t('other')}
      </Button>
    </Screen>
  );
}
