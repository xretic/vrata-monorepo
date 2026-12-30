// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button } from '@vrata/ui';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { Screen } from './screen';

export interface CheckInboxProps {
	readonly after: 'signUp' | 'signUpInvited' | 'reset';
	readonly email: string;
	readonly trail?: ReactNode;
	readonly onOtherEmail: () => void;
}

/** The same page whether or not the address has an account (SEC-AUTH-03). */
export function CheckInbox({ after, email, trail, onOtherEmail }: CheckInboxProps) {
	const t = useTranslations('inbox');
	return (
		<Screen
			trail={trail}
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
