// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AddIcon, Button, Field, Input, LinkIcon } from '@vrata/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { z } from 'zod';
import { PAGE_FIELDS, pageProblem } from '../../../entities/client';
import { clientCreatedResponse } from '../../../shared/api/answers';
import { bffErrorCode, bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';
import { newApplicationSchema, type NewApplication } from '../model/form';

export type CreatedApplication = z.infer<typeof clientCreatedResponse>;

export interface CreateApplicationFormProps {
	readonly realm: string;
	/** Gets the new secret once. Keep it in component state only (ADR-0021). */
	readonly onCreated: (created: CreatedApplication) => void;
}

export function CreateApplicationForm({ realm, onCreated }: CreateApplicationFormProps) {
	const t = useTranslations('newApplication');
	const app = useTranslations('application');
	const problem = useTranslations('uriProblem');
	const [error, setError] = useState<unknown>();
	const form = useForm<NewApplication>({
		resolver: zodResolver(newApplicationSchema),
		mode: 'onTouched',
		defaultValues: { name: '', clientId: '', verifyEmailUri: '', resetPasswordUri: '' },
	});
	const { errors, isSubmitting } = form.formState;
	const clientIdError = () => {
		if (errors.clientId === undefined) return undefined;
		return errors.clientId.type === 'taken' ? t('clientIdTaken') : t('clientIdInvalid');
	};
	const pageError = (field: (typeof PAGE_FIELDS)[number]) => {
		const reason = pageProblem(form.getValues(field).trim());
		return errors[field] === undefined || reason === undefined ? undefined : problem(reason);
	};

	const create = async (input: NewApplication) => {
		setError(undefined);
		try {
			onCreated(
				await callBff(bffPath(realm, 'clients'), clientCreatedResponse, {
					method: 'POST',
					body: input,
				}),
			);
		} catch (failure) {
			if (bffErrorCode(failure) === 'conflict') {
				form.setError('clientId', { type: 'taken' }, { shouldFocus: true });
			} else {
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
			<Field label={app('name')} error={errors.name ? app('nameMissing') : undefined}>
				{(control) => (
					<Input
						{...control}
						{...form.register('name')}
						maxLength={100}
						autoComplete="off"
					/>
				)}
			</Field>
			<Field label={app('clientId')} hint={t('clientIdHint')} error={clientIdError()}>
				{(control) => (
					<Input {...control} {...form.register('clientId')} mono autoComplete="off" />
				)}
			</Field>
			<fieldset className="flex min-w-0 flex-col gap-5">
				<legend className="text-lg font-semibold">{app('pagesTitle')}</legend>
				<p className="mt-1 max-w-[60ch] text-muted-foreground">{app('pagesText')}</p>
				{PAGE_FIELDS.map((field) => (
					<Field key={field} label={app(field)} error={pageError(field)}>
						{(control) => (
							<Input
								{...control}
								{...form.register(field)}
								mono
								icon={LinkIcon}
								type="url"
								autoComplete="off"
								placeholder="https://"
							/>
						)}
					</Field>
				))}
			</fieldset>
			<Failure error={error} />
			<div>
				<Button type="submit" disabled={isSubmitting}>
					<AddIcon className="size-5" />
					{t('submit')}
				</Button>
			</div>
		</form>
	);
}
