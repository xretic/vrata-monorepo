// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { ConfirmEmailForm } from '../../features/confirm-email';
import { ResetRequestForm } from '../../features/request-password-reset';
import type { AccountApi } from '../../shared/api/account-api';
import { CheckInbox } from '../../shared/ui/check-inbox';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';
import { ToConsole } from '../../shared/ui/to-console';

type Step =
	| { readonly name: 'ask' | 'done' | 'dead' | 'forgot' }
	| { readonly name: 'sent'; readonly email: string };

export interface VerifyEmailPageProps {
	/** `null`: the link has no valid token. `undefined`: not known yet (server rendering). */
	readonly token: string | null | undefined;
	readonly account: AccountApi;
	readonly consoleUrl: string;
}

/**
 * Whoever does not know the password did not create the account: they take it over with a new
 * password instead, which also confirms the address (SEC-AUTH-12).
 */
export function VerifyEmailPage({ token, account, consoleUrl }: VerifyEmailPageProps) {
	const t = useTranslations();
	const [step, setStep] = useState<Step>({ name: 'ask' });
	const deadLink = (
		<Screen
			announce={step.name === 'dead'}
			title={t('deadLink.title')}
			text={`${t('deadLink.text')} ${t('deadLink.signIn')}`}
		/>
	);

	const content = () => {
		switch (step.name) {
			case 'ask':
				if (token === undefined) return null;
				if (token === null) return deadLink;
				return (
					<Screen title={t('verify.title')} text={t('verify.text')}>
						<ConfirmEmailForm
							verify={(password) => account.verifyEmail(token, password)}
							onDone={() => {
								setStep({ name: 'done' });
							}}
							onFailure={(failure) => {
								if (failure.error === 'invalid_token') setStep({ name: 'dead' });
							}}
						/>
						<Button
							variant="link"
							className="-mt-2 self-start"
							onClick={() => {
								setStep({ name: 'forgot' });
							}}
						>
							{t('verify.unknown')}
						</Button>
					</Screen>
				);
			case 'done':
				return (
					<Screen announce title={t('verify.doneTitle')} text={t('verify.doneText')}>
						<ToConsole href={consoleUrl} />
					</Screen>
				);
			case 'dead':
				return deadLink;
			case 'forgot':
				return (
					<Screen announce title={t('forgot.title')} text={t('forgot.text')}>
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
							setStep({ name: 'forgot' });
						}}
					/>
				);
		}
	};
	const opening = () => {
		if (step.name === 'done') return 'return';
		const dead = step.name === 'dead' || (step.name === 'ask' && token === null);
		return dead ? 'shut' : 'enter';
	};
	return <GateLayout open={opening()}>{content()}</GateLayout>;
}
