// SPDX-License-Identifier: Apache-2.0
'use client';

import { DoneIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { CreateOrganizationForm } from '../../features/create-organization';
import { Page } from '../../shared/ui/page';

export function NewOrganizationPage() {
	const t = useTranslations('newOrganization');
	return (
		<Page>
			<h1>{t('title')}</h1>
			<div className="mt-6 grid items-start gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
				<div className="min-w-0 rounded-xl border border-border bg-background p-5 shadow-raised sm:p-6">
					<CreateOrganizationForm />
				</div>
				<section className="min-w-0 xl:pt-5">
					<h2>{t('next')}</h2>
					<ul className="mt-3.5 flex flex-col gap-3.5">
						{[t('nextOwner'), t('nextApplication'), t('nextTeam')].map((fact) => (
							<li key={fact} className="flex gap-3">
								<DoneIcon className="mt-0.5 size-5 flex-none text-muted-foreground" />
								<span className="min-w-0">{fact}</span>
							</li>
						))}
					</ul>
				</section>
			</div>
		</Page>
	);
}
