// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { realmUpdateRequest, type RealmUpdateRequest } from '@vrata/contracts/admin';
import { Button, DoneIcon, Field, Input, LOCALE_NAMES, LOCALES, NativeSelect } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { realmResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import type { OpenRealm } from '../../shared/lib/administrator';
import { Failure } from '../../shared/ui/failure';

export interface OrganizationFormProps {
	readonly realm: OpenRealm;
	readonly readOnly: boolean;
}

/** Name, language of the e-mails and registration. The short name is part of every token and stays. */
export function OrganizationForm({ realm, readOnly }: OrganizationFormProps) {
	const t = useTranslations('newOrganization');
	const common = useTranslations('common');
	const router = useRouter();
	const id = useId();
	const [error, setError] = useState<unknown>();
	const [saved, setSaved] = useState(false);
	const { displayName, locale, registrationEnabled } = realm;
	const form = useForm<RealmUpdateRequest>({
		resolver: zodResolver(realmUpdateRequest),
		// What the server says now, except in fields that are being changed.
		values: { displayName, locale, registrationEnabled },
		resetOptions: { keepDirtyValues: true },
	});
	const { errors, isSubmitting, isDirty, dirtyFields } = form.formState;
	const save = async (input: RealmUpdateRequest) => {
		setError(undefined);
		setSaved(false);
		try {
			await callBff(bffPath(realm.slug), realmResponse, {
				method: 'PUT',
				// Only what was changed here: somebody else may have changed the rest since the page was opened.
				body: {
					...(dirtyFields.displayName === true && { displayName: input.displayName }),
					...(dirtyFields.locale === true && { locale: input.locale }),
					...(dirtyFields.registrationEnabled === true && {
						registrationEnabled: input.registrationEnabled,
					}),
				},
			});
			form.reset(input);
			setSaved(true);
			router.refresh();
		} catch (failure) {
			setError(failure);
		}
	};
	return (
		<form
			noValidate
			method="post"
			className="flex flex-col gap-6"
			onSubmit={(event) => {
				void form.handleSubmit(save)(event);
			}}
		>
			<Field
				label={t('name')}
				hint={t('nameHint')}
				error={errors.displayName ? t('nameInvalid') : undefined}
			>
				{(control) => (
					<Input
						{...control}
						{...form.register('displayName')}
						maxLength={100}
						readOnly={readOnly}
						autoComplete="organization"
					/>
				)}
			</Field>
			<div className="flex flex-col gap-1.5">
				<span className="text-sm font-medium">{t('locale')}</span>
				<NativeSelect
					bordered
					aria-label={t('locale')}
					className="w-fit"
					{...form.register('locale', { disabled: readOnly })}
				>
					{LOCALES.map((one) => (
						<option key={one} value={one} lang={one}>
							{LOCALE_NAMES[one]}
						</option>
					))}
				</NativeSelect>
			</div>
			<div className="flex gap-3">
				<input
					type="checkbox"
					id={`${id}-registration`}
					aria-describedby={`${id}-registration-hint`}
					className="mt-0.5 size-5 flex-none accent-primary"
					{...form.register('registrationEnabled', { disabled: readOnly })}
				/>
				<div className="min-w-0">
					<label htmlFor={`${id}-registration`} className="font-medium">
						{t('registration')}
					</label>
					<p
						id={`${id}-registration-hint`}
						className="mt-1 text-sm text-muted-foreground"
					>
						{t('registrationHint')}
					</p>
				</div>
			</div>
			<Failure error={error} />
			{!readOnly && (
				<div className="flex flex-wrap items-center gap-3">
					<Button type="submit" disabled={isSubmitting}>
						<DoneIcon className="size-5" />
						{common('save')}
					</Button>
					<p role="status" className="font-medium text-primary">
						{saved && !isDirty && common('saved')}
					</p>
				</div>
			)}
		</form>
	);
}
