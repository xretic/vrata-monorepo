// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Button, ConfirmDialog, Field, FieldError, PasswordInput, SecureIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import type { UserDetails } from '../../entities/user';
import { userCommandResponse } from '../../shared/api/answers';
import { bffErrorCode, bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export interface UserCredentialsProps {
	readonly realm: string;
	readonly user: UserDetails;
}

/** A new password for somebody, and a way back in for who lost their authenticator app. */
export function UserCredentials({ realm, user }: UserCredentialsProps) {
	const t = useTranslations('user');
	const common = useTranslations('common');
	const router = useRouter();
	const [password, setPassword] = useState('');
	const [asking, setAsking] = useState(false);
	const onSuccess = () => {
		router.refresh();
	};
	const set = useMutation({
		mutationFn: (value: string) =>
			callBff(bffPath(realm, 'users', user.id, 'password'), userCommandResponse, {
				method: 'PUT',
				body: { password: value },
			}),
		onSuccess: () => {
			setPassword('');
			onSuccess();
		},
	});
	const removeFactor = useMutation({
		mutationFn: () =>
			callBff(bffPath(realm, 'users', user.id, 'mfa'), userCommandResponse, {
				method: 'DELETE',
				body: {},
			}),
		onSuccess,
	});
	return (
		<div className="flex flex-col gap-5">
			<form
				noValidate
				method="post"
				className="flex flex-col gap-3"
				onSubmit={(event) => {
					event.preventDefault();
					if (password !== '') set.mutate(password);
				}}
			>
				<Field label={t('newPassword')} hint={t('newPasswordHint')}>
					{(control) => (
						<PasswordInput
							{...control}
							autoComplete="new-password"
							showLabel={t('showPassword')}
							hideLabel={t('hidePassword')}
							value={password}
							onChange={(event) => {
								setPassword(event.target.value);
							}}
						/>
					)}
				</Field>
				{set.error !== null && bffErrorCode(set.error) === 'weak_password' ? (
					<FieldError>{t('weakPassword')}</FieldError>
				) : (
					<Failure error={set.error} />
				)}
				<div className="flex flex-wrap items-center gap-3">
					<Button type="submit" disabled={set.isPending || password === ''}>
						{t('setPassword')}
					</Button>
					<p role="status" className="font-medium text-primary">
						{set.isSuccess && t('passwordWasSet', { count: set.data.revoked })}
					</p>
				</div>
			</form>
			{user.mfa && (
				<div>
					<Button
						variant="outline"
						disabled={removeFactor.isPending}
						onClick={() => {
							setAsking(true);
						}}
					>
						<SecureIcon className="size-[18px]" />
						{t('removeFactor')}
					</Button>
					<Failure error={removeFactor.error} />
					<ConfirmDialog
						open={asking}
						onOpenChange={setAsking}
						title={t('removeFactorTitle', { email: user.email })}
						description={t('removeFactorText')}
						confirmLabel={t('removeFactor')}
						cancelLabel={common('cancel')}
						onConfirm={() => {
							removeFactor.mutate();
						}}
					/>
				</div>
			)}
		</div>
	);
}
