// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { Action } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

export interface SignOutFormProps extends Pick<Action, 'busy' | 'failure'> {
	readonly onAnswer: (signOut: boolean) => void;
}

/** Another site can send the browser here, so nobody is signed out without a click. */
export function SignOutForm({ busy, failure, onAnswer }: SignOutFormProps) {
	const t = useTranslations('signOut');
	const answer = (signOut: boolean) => () => {
		onAnswer(signOut);
	};
	return (
		<>
			<FormError error={failure?.error} />
			<div className="flex flex-col gap-3">
				<Button size="lg" disabled={busy} onClick={answer(true)}>
					{t('submit')}
				</Button>
				<Button size="lg" variant="outline" disabled={busy} onClick={answer(false)}>
					{t('stay')}
				</Button>
			</div>
		</>
	);
}
