// SPDX-License-Identifier: Apache-2.0
'use client';

import { NativeSelect } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { ORGANIZATIONS_HREF, sectionHref, type Section } from '../../shared/lib/links';

export interface RealmSwitcherProps {
	readonly realms: readonly { readonly slug: string; readonly displayName: string }[];
	readonly current: string;
	/** Opens the same section of the other organization; its objects are different ones. */
	readonly section: Section;
	readonly className?: string | undefined;
}

export function RealmSwitcher({ realms, current, section, className }: RealmSwitcherProps) {
	const t = useTranslations('common');
	const router = useRouter();
	return (
		<NativeSelect
			bordered
			aria-label={t('organization')}
			className={className}
			value={current}
			onChange={(event) => {
				const slug = event.target.value;
				router.push(slug === '' ? ORGANIZATIONS_HREF : sectionHref(slug, section));
			}}
		>
			{/* An address typed by hand can name one that does not exist. */}
			{!realms.some(({ slug }) => slug === current) && (
				<option value={current}>{current}</option>
			)}
			{realms.map(({ slug, displayName }) => (
				// Names are not unique; the slug is.
				<option key={slug} value={slug}>{`${displayName} (${slug})`}</option>
			))}
			<option value="">{t('allOrganizations')}</option>
		</NativeSelect>
	);
}
