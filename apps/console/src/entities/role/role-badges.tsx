// SPDX-License-Identifier: Apache-2.0
'use client';

import type { RoleLabel } from '@vrata/contracts/admin';
import { useTranslations } from 'use-intl';
import { RoleDot } from './role-dot';

export function RoleBadge({ role }: { readonly role: Pick<RoleLabel, 'name' | 'color'> }) {
	return (
		<span className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 text-sm font-medium">
			<RoleDot color={role.color} />
			<span className="min-w-0 truncate">{role.name}</span>
		</span>
	);
}

/** Every role that somebody has, from the strongest. */
export function RoleBadges({ roles }: { readonly roles: readonly RoleLabel[] }) {
	const t = useTranslations('roleEditor');
	if (roles.length === 0)
		return <span className="text-sm text-muted-foreground">{t('none')}</span>;
	return (
		<ul className="flex min-w-0 flex-wrap gap-1.5">
			{roles.map((role) => (
				<li key={role.id} className="flex max-w-full">
					<RoleBadge role={role} />
				</li>
			))}
		</ul>
	);
}
