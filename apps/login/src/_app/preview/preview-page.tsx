// SPDX-License-Identifier: Apache-2.0
'use client';

import { followRedirect, leaveTo, type Navigate } from '../../shared/lib/navigate';
import { InteractionPage } from '../../_pages/interaction';
import { LogoutPage } from '../../_pages/logout';
import { ResetPasswordPage } from '../../_pages/reset-password';
import { VerifyEmailPage } from '../../_pages/verify-email';
import { demoAccountApi, demoInteractionApi, demoLogoutApi } from './demo-api';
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
			return (
				<ResetPasswordPage
					consoleUrl="#"
					token="demo"
					minPasswordLength={15}
					account={account}
				/>
			);
		case 'verify-email':
			return <VerifyEmailPage consoleUrl="#" token="demo" account={account} />;
		case 'dead-link':
			return (
				<ResetPasswordPage
					consoleUrl="#"
					token={null}
					minPasswordLength={15}
					account={account}
				/>
			);
		case 'logout':
			return (
				<LogoutPage
					request={{ xsrf: 'demo', confirm: true }}
					api={demoLogoutApi}
					leave={leaveTo}
				/>
			);
		case 'sign-in':
		case 'code':
		case 'authenticator':
		case 'expired':
			return (
				<InteractionPage
					prompt={screen}
					appName="Vrata Console"
					signUp="open"
					minPasswordLength={15}
					api={demoInteractionApi}
					account={account}
					navigate={screen === 'sign-in' ? followRedirect : slowly}
				/>
			);
	}
}
