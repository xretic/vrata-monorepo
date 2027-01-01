// SPDX-License-Identifier: Apache-2.0
'use client';

import { buttonClasses } from '@vrata/ui';
import { useTranslations } from 'use-intl';

/** Another origin, so a plain link. */
export function ToConsole({ href }: { readonly href: string }) {
	const t = useTranslations('common');
	return (
		<a href={href} className={buttonClasses({ size: 'lg' })}>
			{t('toConsole')}
		</a>
	);
}
