// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { invitationCreateRequest, type InvitationCreateRequest } from '@vrata/contracts/admin';
import { Button, Field, FieldError, Input, MailIcon, NewUserIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { RoleSelect } from '../../entities/member';
import { invitationResponse } from '../../shared/api/answers';
import { bffErrorCode, bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export function InviteForm({ realm }: { readonly realm: string }) {
	const t = useTranslations('members');
	const common = useTranslations('common');
	const roles = useTranslations('roles');
	const router = useRouter();
	const [error, setError] = useState<unknown>();
	const [sentTo, setSentTo] = useState<string>();
	const form = useForm<InvitationCreateRequest>({
		resolver: zodResolver(invitationCreateRequest),
		// The least powerful role: more is one deliberate choice away.
		defaultValues: { email: '', role: 'viewer' },
	});
	const { errors, isSubmitting } = form.formState;
	const problem = () => {
		if (error === undefined) return null;
		const code = bffErrorCode(error);
		if (code === 'conflict') return <FieldError>{t('alreadyMember')}</FieldError>;
		if (code === 'too_many') return <FieldError>{t('tooMany')}</FieldError>;
		return <Failure error={error} />;
	};
	const invite = async (input: InvitationCreateRequest) => {
		setError(undefined);
		setSentTo(undefined);
		try {
			const { email } = await callBff(bffPath(realm, 'invitations'), invitationResponse, {
				method: 'POST',
				body: input,
			});
			setSentTo(email);
			form.reset();
			router.refresh();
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
				void form.handleSubmit(invite)(event);
			}}
		>
			<Field
				label={common('email')}
				hint={t('emailHint')}
				error={errors.email ? t('emailInvalid') : undefined}
			>
				{(control) => (
					<Input
						{...control}
						{...form.register('email')}
						icon={MailIcon}
						type="email"
						autoComplete="off"
						maxLength={254}
					/>
				)}
			</Field>
			<Controller
				control={form.control}
				name="role"
				render={({ field }) => (
					<div className="flex flex-col gap-1.5">
						<span className="text-sm font-medium">{t('role')}</span>
						<RoleSelect
							label={t('role')}
							value={field.value}
							className="w-full"
							onChange={field.onChange}
						/>
						<p className="text-sm text-muted-foreground">
							{roles(`${field.value}.member`)}
						</p>
					</div>
				)}
			/>
			{problem()}
			<div>
				<Button type="submit" disabled={isSubmitting}>
					<NewUserIcon className="size-[18px]" />
					{t('invite')}
				</Button>
			</div>
			<p role="status" className="font-medium text-primary empty:-mt-5">
				{sentTo !== undefined && t('sent', { email: sentTo })}
			</p>
		</form>
	);
}
