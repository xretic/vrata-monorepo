// SPDX-License-Identifier: Apache-2.0
'use client';

import { ApplicationsIcon, EmptyState } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export function NoApplications() {
	const t = useTranslations('applications');
	return <EmptyState icon={ApplicationsIcon} title={t('emptyTitle')} text={t('emptyText')} />;
}
