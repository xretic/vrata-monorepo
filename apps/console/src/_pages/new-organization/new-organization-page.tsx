// SPDX-License-Identifier: Apache-2.0
'use client';

import { DoneIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { CreateOrganizationForm } from '../../features/create-organization';

export function NewOrganizationPage() {
	const t = useTranslations('newOrganization');
	return (
		<main className="mx-auto max-w-[1180px] px-5 py-8 lg:px-12 lg:py-10">
			<h1>{t('title')}</h1>
			<div className="mt-8 grid items-start gap-12 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
				<CreateOrganizationForm />
				<section className="min-w-0">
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
		</main>
	);
}
