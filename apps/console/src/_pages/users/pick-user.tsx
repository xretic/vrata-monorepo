// SPDX-License-Identifier: Apache-2.0
'use client';

import { EmptyState, UsersIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export function PickUser() {
	const t = useTranslations('users');
	return <EmptyState icon={UsersIcon} title={t('pickTitle')} text={t('pickText')} />;
}
