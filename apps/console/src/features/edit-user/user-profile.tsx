// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { userUpdateRequest } from '@vrata/contracts/admin';
import { Button, DoneIcon, Field, FieldError, Input, MailIcon, ProfileIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { z } from 'zod';
import type { UserDetails } from '../../entities/user';
import { userDetailsResponse } from '../../shared/api/answers';
import { bffErrorCode, bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export interface UserProfileProps {
	readonly realm: string;
	readonly user: UserDetails;
	/** Another address is a way into the account, so it takes a right of its own. */
	readonly canChangeEmail: boolean;
}

/** What a user is called and how to reach them. */
export function UserProfile({ realm, user, canChangeEmail }: UserProfileProps) {
	const t = useTranslations('user');
	const common = useTranslations('common');
	const members = useTranslations('members');
	const router = useRouter();
	const queryClient = useQueryClient();
	const boxId = useId();
	const [error, setError] = useState<unknown>();
	const [saved, setSaved] = useState(false);
	const form = useForm<z.input<typeof userUpdateRequest>>({
		resolver: zodResolver(userUpdateRequest),
		defaultValues: {
			displayName: user.displayName,
			email: user.email,
			emailVerified: user.emailVerified,
		},
	});
	const { errors, isSubmitting } = form.formState;
	const save = async (input: z.input<typeof userUpdateRequest>) => {
		setError(undefined);
		setSaved(false);
		try {
			await callBff(bffPath(realm, 'users', user.id), userDetailsResponse, {
				method: 'PUT',
				body: input,
			});
			setSaved(true);
			router.refresh();
			await queryClient.invalidateQueries({ queryKey: ['users', realm] });
		} catch (failure) {
			setError(failure);
		}
	};
	return (
		<form
			noValidate
			method="post"
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				void form.handleSubmit(save)(event);
			}}
		>
			<Field label={t('name')}>
				{(control) => (
					<Input
						{...control}
						{...form.register('displayName', {
							// No name at all is fine; an empty one is the same.
							setValueAs: (value: string | null) =>
								value === null || value.trim() === '' ? null : value,
						})}
						icon={ProfileIcon}
						maxLength={100}
						autoComplete="off"
					/>
				)}
			</Field>
			<Field
				label={common('email')}
				hint={canChangeEmail ? t('emailHint') : undefined}
				error={errors.email ? members('emailInvalid') : undefined}
			>
				{(control) => (
					<Input
						{...control}
						{...form.register('email')}
						icon={MailIcon}
						type="email"
						maxLength={254}
						autoComplete="off"
						readOnly={!canChangeEmail}
					/>
				)}
			</Field>
			{canChangeEmail && (
				<div className="flex items-center gap-3">
					<input
						type="checkbox"
						id={boxId}
						className="size-5 flex-none accent-primary"
						{...form.register('emailVerified')}
					/>
					<label htmlFor={boxId}>{t('emailConfirmed')}</label>
				</div>
			)}
			{error !== undefined && bffErrorCode(error) === 'conflict' ? (
				<FieldError>{t('emailTaken')}</FieldError>
			) : (
				<Failure error={error} />
			)}
			<div className="flex flex-wrap items-center gap-3">
				<Button type="submit" disabled={isSubmitting}>
					<DoneIcon className="size-5" />
					{common('save')}
				</Button>
				<p role="status" className="font-medium text-primary">
					{saved && common('saved')}
				</p>
			</div>
		</form>
	);
}
