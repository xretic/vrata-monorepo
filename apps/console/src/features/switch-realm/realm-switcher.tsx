// SPDX-License-Identifier: Apache-2.0
'use client';

import { Arch, initialsOf, MoreIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { ORGANIZATIONS_HREF, pictureHref, sectionHref, type Section } from '../../shared/lib/links';

export interface RealmSwitcherProps {
	readonly realms: readonly {
		readonly slug: string;
		readonly displayName: string;
		readonly avatar: string | null;
	}[];
	readonly current: string;
	/** Opens the same section of the other organization; its objects are different ones. */
	readonly section: Section;
}

export function RealmSwitcher({ realms, current, section }: RealmSwitcherProps) {
	const t = useTranslations('common');
	const router = useRouter();
	// An address typed by hand can name one that does not exist.
	const known = realms.find(({ slug }) => slug === current);
	const name = known?.displayName ?? current;
	return (
		<div className="relative flex items-center gap-3 rounded-ui border border-border bg-background px-2.5 py-2 shadow-raised transition-colors duration-150 hover:border-input has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring motion-reduce:transition-none">
			<Arch size="sm" src={pictureHref(known?.avatar)}>
				{initialsOf(name).slice(0, 1)}
			</Arch>
			<span aria-hidden="true" className="flex min-w-0 flex-1 flex-col">
				<span className="truncate font-medium">{name}</span>
				<span className="truncate font-mono text-sm text-muted-foreground">{current}</span>
			</span>
			<MoreIcon className="size-4 flex-none text-muted-foreground" />
			{/* The system's own menu, for phones and screen readers, under what is drawn here. */}
			<select
				aria-label={t('organization')}
				className="absolute inset-0 size-full cursor-pointer opacity-0"
				value={current}
				onChange={(event) => {
					const slug = event.target.value;
					router.push(slug === '' ? ORGANIZATIONS_HREF : sectionHref(slug, section));
				}}
			>
				{known === undefined && <option value={current}>{current}</option>}
				{realms.map(({ slug, displayName }) => (
					// Names are not unique; the slug is.
					<option key={slug} value={slug}>{`${displayName} (${slug})`}</option>
				))}
				<option value="">{t('allOrganizations')}</option>
			</select>
		</div>
	);
}
