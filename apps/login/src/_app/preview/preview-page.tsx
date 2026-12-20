// SPDX-License-Identifier: Apache-2.0
'use client';

import { followRedirect, type Navigate } from '../../shared/lib/navigate';
import { InteractionPage } from '../../_pages/interaction';
import { ResetPasswordPage } from '../../_pages/reset-password';
import { VerifyEmailPage } from '../../_pages/verify-email';
import { demoAccountApi, demoInteractionApi } from './demo-api';
import type { PreviewScreen } from './screens';

// Long enough to see the gate open on the way back to the app.
const slowly: Navigate = (redirectTo) => {
  setTimeout(() => followRedirect(redirectTo), 1_500);
  return true;
};

export interface PreviewPageProps {
  readonly screen: PreviewScreen;
}

export function PreviewPage({ screen }: PreviewPageProps) {
  const account = demoAccountApi;
  switch (screen) {
    case 'reset-password':
      return <ResetPasswordPage token="demo" minPasswordLength={15} account={account} />;
    case 'verify-email':
      return <VerifyEmailPage token="demo" account={account} />;
    case 'dead-link':
      return <ResetPasswordPage token={null} minPasswordLength={15} account={account} />;
    case 'sign-in':
    case 'code':
    case 'authenticator':
    case 'consent':
    case 'expired':
      return (
        <InteractionPage
          prompt={screen}
          appName="Partner reports"
          scopes={['openid', 'email', 'profile', 'offline_access']}
          canSignUp
          minPasswordLength={15}
          api={demoInteractionApi}
          account={account}
          navigate={screen === 'consent' ? slowly : followRedirect}
        />
      );
  }
}
