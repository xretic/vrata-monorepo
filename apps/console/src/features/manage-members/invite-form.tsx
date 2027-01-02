// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { invitationCreateRequest, type InvitationCreateRequest } from '@vrata/contracts/admin';
import { Button, Field, FieldError, Input, MailIcon, NewUserIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { RoleSelect, type Role } from '../../entities/role';
import { invitationResponse } from '../../shared/api/answers';
import { bffErrorCode, bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export interface InviteFormProps {
	readonly realm: string;
	/** From the strongest. */
	readonly roles: readonly Role[];
}

export function InviteForm({ realm, roles }: InviteFormProps) {
	const t = useTranslations('members');
	const common = useTranslations('common');
	const grantable = roles.filter((role) => role.grantable);
	const router = useRouter();
	const [error, setError] = useState<unknown>();
	const [sentTo, setSentTo] = useState<string>();
	const form = useForm<InvitationCreateRequest>({
		resolver: zodResolver(invitationCreateRequest),
		// The least powerful role: more is one deliberate choice away.
		defaultValues: { email: '', role: grantable.at(-1)?.id ?? '' },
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
							roles={grantable}
							value={field.value}
							onChange={field.onChange}
						/>
					</div>
				)}
			/>
			{problem()}
			<div>
				<Button type="submit" disabled={isSubmitting || grantable.length === 0}>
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
