// SPDX-License-Identifier: Apache-2.0
'use client';

import { Card, Field, Input, LinkIcon } from '@vrata/ui';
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
	const values = useDraft((draft) => draft.values);
	const edit = useDraft((draft) => draft.edit);
	return (
		<>
			<Card title={t('generalTitle')}>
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
			</Card>
			<Card title={t('pagesTitle')} text={t('pagesText')}>
				<div className="flex flex-col gap-5">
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
				</div>
			</Card>
		</>
	);
}
