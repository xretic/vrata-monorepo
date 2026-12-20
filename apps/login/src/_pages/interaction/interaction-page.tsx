// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  BackIcon,
  Button,
  ExpiredIcon,
  FieldError,
  IdentityIcon,
  KeyIcon,
  NewUserIcon,
  PasswordIcon,
  PublicAppIcon,
  SecureIcon,
  SignInIcon,
  WelcomeIcon,
  type GateOpening,
} from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { CodeForm } from '../../features/confirm-code';
import { ConsentForm } from '../../features/give-consent';
import { ResetRequestForm } from '../../features/request-password-reset';
import { AuthenticatorKey } from '../../features/set-up-authenticator';
import { SignInForm } from '../../features/sign-in';
import { SignUpForm } from '../../features/sign-up';
import type { AccountApi } from '../../shared/api/account-api';
import type { InteractionApi } from '../../shared/api/interaction-api';
import type { ApiFailure } from '../../shared/api/result';
import type { Navigate } from '../../shared/lib/navigate';
import { CheckInbox } from '../../shared/ui/check-inbox';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';
import { Trail } from '../../shared/ui/trail';

/** The step the idp asks for. */
export type InteractionPrompt = 'sign-in' | 'code' | 'authenticator' | 'consent' | 'expired';

type Step =
  | { readonly name: InteractionPrompt | 'sign-up' | 'forgot' | 'locked' | 'return' }
  | { readonly name: 'sign-up-sent' | 'forgot-sent'; readonly email: string };

const OPENING: Readonly<Record<Step['name'], GateOpening>> = {
  'sign-in': 'enter',
  'sign-up': 'enter',
  'sign-up-sent': 'enter',
  forgot: 'enter',
  'forgot-sent': 'enter',
  expired: 'enter',
  code: 'code',
  locked: 'code',
  authenticator: 'code',
  consent: 'consent',
  return: 'return',
};

export interface InteractionPageProps {
  readonly prompt: InteractionPrompt;
  readonly appName: string;
  readonly scopes: readonly string[];
  readonly loginHint?: string | undefined;
  readonly canSignUp: boolean;
  readonly minPasswordLength: number;
  readonly api: InteractionApi;
  readonly account: AccountApi;
  readonly navigate: Navigate;
}

/**
 * One sign-in, from the first step the idp asks for to the way back to the app. It decides
 * nothing: every step sends what the user typed and goes where the idp says (ADR-0013).
 */
export function InteractionPage({
  prompt,
  appName,
  scopes,
  loginHint,
  canSignUp,
  minPasswordLength,
  api,
  account,
  navigate,
}: InteractionPageProps) {
  const t = useTranslations();
  const [step, setStep] = useState<Step>({ name: prompt });
  const [moved, setMoved] = useState(false);
  const [lost, setLost] = useState(false);

  const go = (next: Step) => {
    setMoved(true);
    setStep(next);
  };
  const follow = (redirectTo: string) => {
    setLost(!navigate(redirectTo));
  };
  const fail = (failure: ApiFailure) => {
    if (failure.error === 'interaction_expired') go({ name: 'expired' });
  };
  const failCode = (failure: ApiFailure) => {
    if (failure.error === 'rate_limited') go({ name: 'locked' });
    else fail(failure);
  };

  const trail = (current: string) => (
    <Trail
      current={current}
      onSignIn={() => {
        go({ name: 'sign-in' });
      }}
    />
  );

  const content = () => {
    switch (step.name) {
      case 'sign-in':
        return (
          <Screen icon={SignInIcon} announce={moved} title={t('signIn.title', { app: appName })}>
            <SignInForm
              signIn={(input) => api.signIn(input)}
              loginHint={loginHint}
              onDone={follow}
              onFailure={fail}
            />
            <div className="-mt-2 flex flex-wrap justify-between gap-x-6">
              <Button
                variant="link"
                onClick={() => {
                  go({ name: 'forgot' });
                }}
              >
                {t('signIn.forgot')}
              </Button>
              {canSignUp && (
                <Button
                  variant="link"
                  onClick={() => {
                    go({ name: 'sign-up' });
                  }}
                >
                  {t('signIn.create')}
                </Button>
              )}
            </div>
          </Screen>
        );
      case 'sign-up':
        return (
          <Screen
            icon={NewUserIcon}
            tone="blue"
            announce={moved}
            trail={trail(t('signUp.title'))}
            title={t('signUp.title')}
            text={t('signUp.text', { app: appName })}
          >
            <SignUpForm
              register={(input) => api.register(input)}
              minPasswordLength={minPasswordLength}
              onDone={(email) => {
                go({ name: 'sign-up-sent', email });
              }}
              onFailure={fail}
            />
            <Button
              variant="link"
              className="-mt-2 self-start"
              onClick={() => {
                go({ name: 'sign-in' });
              }}
            >
              <BackIcon className="size-[18px]" />
              {t('signUp.have')}
            </Button>
          </Screen>
        );
      case 'sign-up-sent':
        return (
          <CheckInbox
            after="signUp"
            trail={trail(t('signUp.title'))}
            email={step.email}
            onOtherEmail={() => {
              go({ name: 'sign-up' });
            }}
          />
        );
      case 'forgot':
        return (
          <Screen
            icon={KeyIcon}
            tone="amber"
            announce={moved}
            trail={trail(t('forgot.title'))}
            title={t('forgot.title')}
            text={t('forgot.text')}
          >
            <ResetRequestForm
              requestReset={(email) => account.requestPasswordReset(email)}
              onDone={(email) => {
                go({ name: 'forgot-sent', email });
              }}
            />
          </Screen>
        );
      case 'forgot-sent':
        return (
          <CheckInbox
            after="reset"
            trail={trail(t('forgot.title'))}
            email={step.email}
            onOtherEmail={() => {
              go({ name: 'forgot' });
            }}
          />
        );
      case 'code':
        return (
          <Screen
            icon={SecureIcon}
            tone="violet"
            announce={moved}
            title={t('code.title')}
            text={t('code.text')}
          >
            <CodeForm
              confirmCode={(code) => api.confirmCode(code)}
              onDone={follow}
              onFailure={failCode}
            />
          </Screen>
        );
      case 'locked':
        return (
          <Screen
            icon={PasswordIcon}
            tone="rose"
            announce
            title={t('code.lockedTitle')}
            text={t('code.lockedText')}
          />
        );
      case 'authenticator':
        return (
          <Screen
            icon={PublicAppIcon}
            tone="violet"
            announce={moved}
            title={t('authenticator.title')}
            text={t('authenticator.text')}
          >
            <AuthenticatorKey start={() => api.startAuthenticator()} onFailure={fail}>
              <CodeForm
                confirmCode={(code) => api.confirmCode(code)}
                onDone={follow}
                onFailure={failCode}
              />
            </AuthenticatorKey>
          </Screen>
        );
      case 'consent':
        return (
          <Screen
            icon={IdentityIcon}
            tone="blue"
            announce={moved}
            title={t('consent.title', { app: appName })}
            text={t('consent.text')}
          >
            <ConsentForm
              scopes={scopes}
              allow={() => api.consent()}
              deny={() => api.abort()}
              onAllowed={(redirectTo) => {
                go({ name: 'return' });
                follow(redirectTo);
              }}
              onDenied={follow}
              onFailure={fail}
            />
          </Screen>
        );
      case 'return':
        return (
          <Screen
            icon={WelcomeIcon}
            announce
            title={t('return.title')}
            text={t('return.text', { app: appName })}
          />
        );
      case 'expired':
        return (
          <Screen
            icon={ExpiredIcon}
            tone="amber"
            announce={moved}
            title={t('expired.title')}
            text={t('expired.text')}
          />
        );
    }
  };

  return (
    <GateLayout open={OPENING[step.name]}>
      {content()}
      {lost && (
        <div className="mt-5">
          <FieldError>{t('common.failed')}</FieldError>
        </div>
      )}
    </GateLayout>
  );
}
