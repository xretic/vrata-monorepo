// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { LOCALES } from '@vrata/contracts/realm-settings';
import { AddIcon, Button, Field, FieldError, Input, NativeSelect } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { realmResponse } from '../../../shared/api/answers';
import { bffErrorCode, callBff } from '../../../shared/api/call-bff';
import { sectionHref } from '../../../shared/lib/links';
import { Failure } from '../../../shared/ui/failure';
import {
	MAIL_LANGUAGES,
	newOrganizationSchema,
	suggestSlug,
	type NewOrganization,
	type NewOrganizationInput,
} from '../model/form';

/** The person who fills it in becomes the owner. */
export function CreateOrganizationForm() {
	const t = useTranslations('newOrganization');
	const router = useRouter();
	const registrationHintId = useId();
	const [error, setError] = useState<unknown>();
	const form = useForm<NewOrganizationInput, unknown, NewOrganization>({
		resolver: zodResolver(newOrganizationSchema),
		mode: 'onTouched',
		defaultValues: { displayName: '', slug: '', locale: 'en', registrationEnabled: true },
	});
	const { errors, isSubmitting, isSubmitSuccessful, dirtyFields } = form.formState;
	const slugError = () => {
		if (errors.slug === undefined) return undefined;
		return errors.slug.type === 'taken' ? t('slugTaken') : t('slugInvalid');
	};

	const nameError = () => {
		if (errors.displayName === undefined) return undefined;
		return errors.displayName.type === 'too_small' ? t('nameMissing') : t('nameInvalid');
	};

	const create = async (input: NewOrganization) => {
		setError(undefined);
		try {
			const { slug } = await callBff('/api/realms', realmResponse, {
				method: 'POST',
				body: input,
			});
			router.push(sectionHref(slug, 'applications'));
			router.refresh();
		} catch (failure) {
			if (bffErrorCode(failure) === 'conflict') {
				form.setError('slug', { type: 'taken' }, { shouldFocus: true });
			} else {
				form.setError('root', {});
				setError(failure);
			}
		}
	};

	return (
		<form
			noValidate
			method="post"
			className="flex min-w-0 flex-col gap-7"
			onSubmit={(event) => {
				void form.handleSubmit(create)(event);
			}}
		>
			<Field label={t('name')} hint={t('nameHint')} error={nameError()}>
				{(control) => (
					<Input
						{...control}
						{...form.register('displayName', {
							onChange: (event: { target: { value: string } }) => {
								// Follows the name until somebody writes their own.
								if (dirtyFields.slug !== true)
									form.resetField('slug', {
										defaultValue: suggestSlug(event.target.value),
									});
							},
						})}
						maxLength={100}
						autoComplete="organization"
					/>
				)}
			</Field>
			<Field label={t('slug')} hint={t('slugHint')} error={slugError()}>
				{(control) => (
					<Input
						{...control}
						{...form.register('slug')}
						mono
						maxLength={32}
						autoComplete="off"
					/>
				)}
			</Field>
			<div className="flex flex-col gap-1.5">
				<span className="text-sm font-medium">{t('locale')}</span>
				<NativeSelect
					bordered
					aria-label={t('locale')}
					className="w-fit"
					{...form.register('locale')}
				>
					{LOCALES.map((locale) => (
						<option key={locale} value={locale}>
							{MAIL_LANGUAGES[locale]}
						</option>
					))}
				</NativeSelect>
			</div>
			<div className="flex gap-3">
				<input
					type="checkbox"
					id={`${registrationHintId}-box`}
					aria-describedby={registrationHintId}
					className="mt-0.5 size-5 flex-none accent-primary"
					{...form.register('registrationEnabled')}
				/>
				<div className="min-w-0">
					<label htmlFor={`${registrationHintId}-box`} className="font-medium">
						{t('registration')}
					</label>
					<p id={registrationHintId} className="mt-1 text-sm text-muted-foreground">
						{t('registrationHint')}
					</p>
				</div>
			</div>
			{bffErrorCodeOf(error) === 'too_many' ? (
				<FieldError>{t('tooMany')}</FieldError>
			) : (
				<Failure error={error} />
			)}
			<div>
				<Button type="submit" disabled={isSubmitting || isSubmitSuccessful}>
					<AddIcon className="size-5" />
					{t('submit')}
				</Button>
			</div>
		</form>
	);
}

const bffErrorCodeOf = (error: unknown) => (error === undefined ? undefined : bffErrorCode(error));
