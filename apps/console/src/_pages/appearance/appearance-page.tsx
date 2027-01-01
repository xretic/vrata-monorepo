// SPDX-License-Identifier: Apache-2.0
'use client';

import type { RealmBrandingRequest } from '@vrata/contracts/branding';
import { useTranslations } from 'use-intl';
import { EditBranding } from '../../features/edit-branding';
import { Trail } from '../../shared/ui/trail';

export interface AppearancePageProps {
	readonly realm: string;
	readonly branding: RealmBrandingRequest;
	readonly canWrite: boolean;
}

export function AppearancePage({ realm, branding, canWrite }: AppearancePageProps) {
	const t = useTranslations('appearance');
	const readOnlyText = useTranslations('common')('readOnly');
	return (
		<main className="mx-auto max-w-[1180px] px-5 py-8 lg:px-12 lg:py-10">
			<Trail realm={realm} section="appearance" />
			<h1>{t('title')}</h1>
			<p className="mt-3 max-w-[60ch] text-muted-foreground">{t('text')}</p>
			{!canWrite && <p className="mt-3">{readOnlyText}</p>}
			<EditBranding realm={realm} branding={branding} readOnly={!canWrite} />
		</main>
	);
}
