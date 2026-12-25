// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { verifyEmailRequest, type EmailVerified } from '@vrata/contracts/interaction';
import { Button, Field, PasswordInput } from '@vrata/ui';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

const passwordOnly = verifyEmailRequest.pick({ password: true });

export interface ConfirmEmailFormProps {
	readonly verify: (password: string) => Promise<ApiResult<EmailVerified>>;
	readonly onDone: () => void;
	readonly onFailure: (failure: ApiFailure) => void;
}

/**
 * Asks for the password of the account: somebody else may have registered this address with a
 * password of their own (SEC-AUTH-12). Mail scanners that open the link confirm nothing either.
 */
export function ConfirmEmailForm({ verify, onDone, onFailure }: ConfirmEmailFormProps) {
	const t = useTranslations('verify');
	const common = useTranslations('common');
	const { busy, failure, run } = useAction(onFailure);
	const { register, handleSubmit, formState } = useForm({
		resolver: zodResolver(passwordOnly),
		defaultValues: { password: '' },
	});
	return (
		<form
			noValidate
			method="post"
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				void handleSubmit(({ password }) => run(() => verify(password), onDone))(event);
			}}
		>
			<FormError error={failure?.error} wrong={t('wrong')} />
			<Field
				label={common('password')}
				error={formState.errors.password ? common('passwordMissing') : undefined}
			>
				{(control) => (
					<PasswordInput
						{...control}
						{...register('password')}
						size="lg"
						autoComplete="current-password"
						showLabel={common('show')}
						hideLabel={common('hide')}
					/>
				)}
			</Field>
			<Button type="submit" size="lg" disabled={busy}>
				{t('submit')}
			</Button>
		</form>
	);
}
