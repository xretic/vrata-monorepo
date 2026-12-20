// SPDX-License-Identifier: Apache-2.0
'use client';

import { ExpiredIcon, MailIcon, SuccessIcon } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { ConfirmEmailButton } from '../../features/confirm-email';
import type { AccountApi } from '../../shared/api/account-api';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';

export interface VerifyEmailPageProps {
  /** `null`: the link has no valid token. `undefined`: not known yet (server rendering). */
  readonly token: string | null | undefined;
  readonly account: AccountApi;
}

export function VerifyEmailPage({ token, account }: VerifyEmailPageProps) {
  const t = useTranslations();
  const [step, setStep] = useState<'ask' | 'done' | 'dead'>('ask');
  if (token === undefined) return <GateLayout>{null}</GateLayout>;
  if (token === null || step === 'dead') {
    return (
      <GateLayout>
        <Screen
          icon={ExpiredIcon}
          tone="amber"
          announce={step === 'dead'}
          title={t('deadLink.title')}
          text={`${t('deadLink.text')} ${t('deadLink.signIn')}`}
        />
      </GateLayout>
    );
  }
  return (
    <GateLayout>
      {step === 'done' ? (
        <Screen
          icon={SuccessIcon}
          announce
          title={t('verify.doneTitle')}
          text={t('verify.doneText')}
        />
      ) : (
        <Screen icon={MailIcon} tone="blue" title={t('verify.title')} text={t('verify.text')}>
          <ConfirmEmailButton
            verify={() => account.verifyEmail(token)}
            onDone={() => {
              setStep('done');
            }}
            onFailure={(failure) => {
              if (failure.error === 'invalid_token') setStep('dead');
            }}
          />
        </Screen>
      )}
    </GateLayout>
  );
}
