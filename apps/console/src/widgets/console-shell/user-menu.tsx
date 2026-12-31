// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	Avatar,
	Badge,
	buttonClasses,
	LocaleSwitcher,
	MoreIcon,
	OrganizationIcon,
	SettingsIcon,
	type Locale,
	type Theme,
} from '@vrata/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { ChooseTheme } from '../../features/choose-theme';
import { SignOutButton } from '../../features/sign-out';
import type { AdministratorRole, SignedInAdministrator } from '../../shared/lib/administrator';
import { ORGANIZATIONS_HREF, SETTINGS_HREF } from '../../shared/lib/links';

const PLACES = [
	[ORGANIZATIONS_HREF, 'organizations.title', OrganizationIcon],
	[SETTINGS_HREF, 'common.settings', SettingsIcon],
] as const;

export interface UserMenuProps {
	readonly administrator: SignedInAdministrator;
	/** In the organization that is open. */
	readonly memberRole: AdministratorRole | null;
	readonly locale: Locale;
	readonly theme: Theme;
}

/** Who is signed in; opens their role, settings and the way out. */
export function UserMenu({
	administrator: { role: operatorRole, profile },
	memberRole,
	locale,
	theme,
}: UserMenuProps) {
	const t = useTranslations();
	const pathname = usePathname();
	const role = memberRole ?? operatorRole;
	const roleName = role === null ? undefined : t(`roles.${role}.name`);
	const name = profile?.name ?? profile?.email ?? t('common.noName');
	return (
		<>
			<button
				type="button"
				popoverTarget="user-menu"
				className="relative flex min-h-11 items-center gap-2.5 rounded-full border border-transparent py-1 ps-1 pe-2.5 text-start hover:bg-muted [&:has(+:popover-open)]:bg-muted"
			>
				<Avatar name={name} size="sm" tone="primary" />
				<span className="sr-only">{t('common.accountMenu')}</span>
				<span className="flex max-w-44 flex-col leading-tight max-xl:sr-only">
					<span className="truncate text-sm font-medium">{name}</span>
					{roleName !== undefined && (
						<span className="truncate text-sm text-muted-foreground">{roleName}</span>
					)}
				</span>
				<MoreIcon className="size-3.5 flex-none text-muted-foreground" />
			</button>
			{/* The key closes the menu after a link is followed. */}
			<div
				key={pathname}
				id="user-menu"
				popover="auto"
				className="fixed inset-auto top-[72px] end-5 m-0 w-[min(20rem,calc(100vw-2.5rem))] origin-top-right rtl:origin-top-left scale-95 rounded-xl border border-border bg-background p-2 text-foreground opacity-0 shadow-xl transition-[opacity,scale,display,overlay] transition-discrete duration-150 open:scale-100 open:opacity-100 motion-reduce:transition-none lg:end-8 starting:open:scale-95 starting:open:opacity-0"
			>
				<div className="flex items-start gap-3 px-3 pt-3 pb-4">
					<Avatar name={name} tone="primary" />
					<div className="min-w-0 flex-1">
						<p className="truncate font-medium">{name}</p>
						{typeof profile?.name === 'string' && (
							<p className="truncate text-sm text-muted-foreground">
								{profile.email}
							</p>
						)}
						{roleName !== undefined && (
							<p className="mt-2">
								<Badge tone="green">{roleName}</Badge>
							</p>
						)}
					</div>
				</div>
				<div className="border-t border-border py-2">
					{PLACES.map(([href, label, PlaceIcon]) => (
						<Link
							key={href}
							href={href}
							aria-current={pathname === href ? 'page' : undefined}
							className={buttonClasses({
								variant: 'link',
								className:
									'mx-0 w-full justify-start gap-3 px-3 font-normal aria-[current]:bg-muted',
							})}
						>
							<PlaceIcon className="size-5 text-muted-foreground" />
							{t(label)}
						</Link>
					))}
				</div>
				<div className="flex flex-col gap-3 border-t border-border px-3 py-3">
					<ChooseTheme current={theme} />
					<LocaleSwitcher bordered current={locale} label={t('common.language')} />
				</div>
				<div className="border-t border-border pt-2">
					<SignOutButton inMenu />
				</div>
			</div>
		</>
	);
}
