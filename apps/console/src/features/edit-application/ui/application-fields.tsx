// SPDX-License-Identifier: Apache-2.0
'use client';

import { Field, Input, LinkIcon } from '@vrata/ui';
import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { PAGE_FIELDS, pageProblem } from '../../../entities/client';
import { useDraft } from '../model/draft-context';

export interface ApplicationFieldsProps {
	readonly readOnly: boolean;
}

/** SEC-API-06: whoever owns such a page gets one-time tokens, so the text says so. */
export function ApplicationFields({ readOnly }: ApplicationFieldsProps) {
	const t = useTranslations('application');
	const problem = useTranslations('uriProblem');
	const id = useId();
	const values = useDraft((draft) => draft.values);
	const edit = useDraft((draft) => draft.edit);
	return (
		<>
			<Field
				label={t('name')}
				error={values.name.trim() === '' ? t('nameMissing') : undefined}
			>
				{(control) => (
					<Input
						{...control}
						value={values.name}
						maxLength={100}
						readOnly={readOnly}
						autoComplete="off"
						onChange={(event) => {
							edit({ name: event.target.value });
						}}
					/>
				)}
			</Field>
			<section aria-labelledby={id} className="flex flex-col gap-5">
				<div>
					<h2 id={id}>{t('pagesTitle')}</h2>
					<p className="mt-1 max-w-[60ch] text-muted-foreground">{t('pagesText')}</p>
				</div>
				{PAGE_FIELDS.map((page) => {
					const reason = pageProblem(values[page]);
					return (
						<Field
							key={page}
							label={t(page)}
							error={reason === undefined ? undefined : problem(reason)}
						>
							{(control) => (
								<Input
									{...control}
									mono
									icon={LinkIcon}
									type="url"
									autoComplete="off"
									placeholder="https://"
									value={values[page]}
									readOnly={readOnly}
									onChange={(event) => {
										edit({ [page]: event.target.value });
									}}
								/>
							)}
						</Field>
					);
				})}
			</section>
		</>
	);
}
