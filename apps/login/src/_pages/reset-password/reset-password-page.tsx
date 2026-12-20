// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, ExpiredIcon, KeyIcon, PasswordIcon, SuccessIcon } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { NewPasswordForm } from '../../features/change-password';
import { ResetRequestForm } from '../../features/request-password-reset';
import type { AccountApi } from '../../shared/api/account-api';
import { CheckInbox } from '../../shared/ui/check-inbox';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';

type Step =
  | { readonly name: 'form' | 'done' | 'dead' | 'again' }
  | { readonly name: 'sent'; readonly email: string };

export interface ResetPasswordPageProps {
  /** `null`: the link has no valid token. `undefined`: not known yet (server rendering). */
  readonly token: string | null | undefined;
  readonly minPasswordLength: number;
  readonly account: AccountApi;
}

/** Opened from a reset e-mail, and by the first administrator's link (F1.14). */
export function ResetPasswordPage({ token, minPasswordLength, account }: ResetPasswordPageProps) {
  const t = useTranslations();
  const [step, setStep] = useState<Step>({ name: 'form' });
  const deadLink = (
    <Screen
      icon={ExpiredIcon}
      tone="amber"
      announce={step.name === 'dead'}
      title={t('deadLink.title')}
      text={t('deadLink.text')}
    >
      <Button
        size="lg"
        onClick={() => {
          setStep({ name: 'again' });
        }}
      >
        {t('deadLink.again')}
      </Button>
    </Screen>
  );

  const content = () => {
    switch (step.name) {
      case 'form':
        if (token === undefined) return null;
        if (token === null) return deadLink;
        return (
          <Screen icon={PasswordIcon} tone="violet" title={t('reset.title')} text={t('reset.text')}>
            <NewPasswordForm
              save={(password) => account.completePasswordReset(token, password)}
              minPasswordLength={minPasswordLength}
              onDone={() => {
                setStep({ name: 'done' });
              }}
              onFailure={(failure) => {
                if (failure.error === 'invalid_token') setStep({ name: 'dead' });
              }}
            />
          </Screen>
        );
      case 'done':
        return (
          <Screen
            icon={SuccessIcon}
            announce
            title={t('reset.doneTitle')}
            text={t('reset.doneText')}
          >
            <p className="-mt-4 text-muted-foreground">{t('reset.doneMfa')}</p>
          </Screen>
        );
      case 'dead':
        return deadLink;
      case 'again':
        return (
          <Screen
            icon={KeyIcon}
            tone="amber"
            announce
            title={t('forgot.title')}
            text={t('forgot.text')}
          >
            <ResetRequestForm
              requestReset={(email) => account.requestPasswordReset(email)}
              onDone={(email) => {
                setStep({ name: 'sent', email });
              }}
            />
          </Screen>
        );
      case 'sent':
        return (
          <CheckInbox
            after="reset"
            email={step.email}
            onOtherEmail={() => {
              setStep({ name: 'again' });
            }}
          />
        );
    }
  };
  return <GateLayout>{content()}</GateLayout>;
}
