// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	Avatar,
	Badge,
	buttonClasses,
	cn,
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
import type { SignedInAdministrator } from '../../shared/lib/administrator';
import { ORGANIZATIONS_HREF, pictureHref, SETTINGS_HREF } from '../../shared/lib/links';

const PLACES = [
	[ORGANIZATIONS_HREF, 'organizations.title', OrganizationIcon],
	[SETTINGS_HREF, 'common.settings', SettingsIcon],
] as const;

export interface UserMenuProps {
	readonly administrator: SignedInAdministrator;
	/** Name of their highest role in the organization that is open. */
	readonly memberRole: string | undefined;
	readonly locale: Locale;
	readonly theme: Theme;
	readonly legalUrl: string;
	/** Below the sections on a wide screen; otherwise at the end of the bar on top. */
	readonly beside?: boolean | undefined;
}

/** Who is signed in; opens their role, settings and the way out. */
export function UserMenu({
	administrator: { role: operatorRole, profile },
	memberRole,
	locale,
	theme,
	legalUrl,
	beside = false,
}: UserMenuProps) {
	const t = useTranslations();
	const pathname = usePathname();
	const roleName =
		memberRole ?? (operatorRole === null ? undefined : t(`roles.${operatorRole}.name`));
	const picture = pictureHref(profile?.avatar);
	const name = profile?.name ?? profile?.email ?? t('common.noName');
	return (
		<>
			<button
				type="button"
				popoverTarget="user-menu"
				className={cn(
					'relative flex min-h-11 items-center gap-2.5 rounded-full border border-transparent py-1 ps-1 pe-2.5 text-start transition-colors duration-150 hover:bg-muted motion-reduce:transition-none [&:has(+:popover-open)]:bg-muted',
					beside && 'lg:w-full lg:rounded-ui lg:px-2.5 lg:py-2',
				)}
			>
				<Avatar name={name} src={picture} size="sm" tone="primary" />
				<span className="sr-only">{t('common.accountMenu')}</span>
				<span
					className={cn(
						'flex min-w-0 flex-col',
						beside ? 'flex-1 max-lg:sr-only' : 'max-w-44 max-sm:sr-only',
					)}
				>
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
				className={cn(
					'fixed inset-auto top-[68px] end-4 m-0 w-[min(20rem,calc(100vw-2rem))] origin-top-right scale-97 rounded-xl border border-border bg-background p-2 text-foreground opacity-0 shadow-floating transition-[opacity,scale,display,overlay] transition-discrete duration-150 open:scale-100 open:opacity-100 motion-reduce:transition-none sm:end-6 rtl:origin-top-left starting:open:scale-97 starting:open:opacity-0',
					beside &&
						'lg:start-3 lg:end-auto lg:top-auto lg:bottom-19 lg:origin-bottom-left lg:rtl:origin-bottom-right',
				)}
			>
				<div className="flex items-start gap-3 px-3 pt-3 pb-4">
					<Avatar name={name} src={picture} tone="primary" />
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
				<p className="px-3 pt-2 pb-2 text-sm text-muted-foreground">
					<a href={legalUrl} className="underline-offset-3 hover:underline">
						{t('common.legal')}
					</a>
				</p>
			</div>
		</>
	);
}
