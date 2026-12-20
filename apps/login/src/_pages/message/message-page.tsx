// SPDX-License-Identifier: Apache-2.0
'use client';

import { CompassIcon, SignInIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';

export interface MessagePageProps {
  readonly about: 'home' | 'notFound';
}

/** Pages that only say something: the bare address, and an unknown one. */
export function MessagePage({ about }: MessagePageProps) {
  const t = useTranslations(about);
  return (
    <GateLayout>
      <Screen
        icon={about === 'home' ? SignInIcon : CompassIcon}
        tone={about === 'home' ? 'green' : 'blue'}
        title={t('title')}
        text={t('text')}
      />
    </GateLayout>
  );
}
