// SPDX-License-Identifier: Apache-2.0
'use client';

import { GateLeaf } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export interface SignInPreviewProps {
  readonly appName: string;
  readonly firstParty: boolean;
}

const BUTTON = 'rounded-md bg-primary p-2 text-center text-sm text-primary-foreground';

/** A picture of the page the application's users see. Nothing in it can be used. */
export function SignInPreview({ appName, firstParty }: SignInPreviewProps) {
  const t = useTranslations('preview');
  return (
    <div
      role="img"
      aria-label={t('label')}
      className="flex min-h-60 overflow-hidden rounded-[10px] border border-border"
    >
      <GateLeaf mini open={firstParty ? 'enter' : 'consent'} />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-3.5 px-6 py-5">
        <div className="text-lg leading-6 font-semibold wrap-anywhere">
          {t(firstParty ? 'signIn' : 'consent', { app: appName })}
        </div>
        {firstParty ? (
          <>
            <div className="h-8.5 rounded-md border border-input" />
            <div className="h-8.5 rounded-md border border-input" />
            <div className={BUTTON}>{t('submit')}</div>
          </>
        ) : (
          <>
            <div className="text-sm text-muted-foreground">{t('consentText')}</div>
            <div className={BUTTON}>{t('allow')}</div>
          </>
        )}
      </div>
    </div>
  );
}
