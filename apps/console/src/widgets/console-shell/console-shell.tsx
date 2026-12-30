// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	ApplicationsIcon,
	AuditIcon,
	BackIcon,
	Button,
	buttonClasses,
	Logo,
	MenuIcon,
	TeamIcon,
	UsersIcon,
	type Icon,
} from '@vrata/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { isConsoleClient } from '../../entities/client';
import { RealmSwitcher } from '../../features/switch-realm';
import type { OpenRealm } from '../../shared/lib/administrator';
import {
	newApplicationHref,
	ORGANIZATIONS_HREF,
	sectionHref,
	type Section,
} from '../../shared/lib/links';
import { UserMenu, type UserMenuProps } from './user-menu';

const SECTIONS: readonly (readonly [Section, Icon])[] = [
	['applications', ApplicationsIcon],
	['users', UsersIcon],
	['members', TeamIcon],
	['audit', AuditIcon],
];

export interface ConsoleShellProps extends Omit<UserMenuProps, 'memberRole'> {
	/** Absent on pages that belong to no organization. */
	readonly realm: string | undefined;
	readonly realms: readonly OpenRealm[];
	readonly children: ReactNode;
}

export function ConsoleShell({ realm, realms, children, ...user }: ConsoleShellProps) {
	const memberRole = realms.find(({ slug }) => slug === realm)?.role ?? null;
	return (
		<>
			<header className="flex min-h-[68px] items-center gap-x-6 border-b border-border px-5 py-3 max-md:gap-x-2 lg:px-8">
				<Logo />
				{realm === undefined ? <WayBack /> : <Navigation realm={realm} realms={realms} />}
				<div className={realm === undefined ? 'ml-auto' : 'md:ml-auto'}>
					<UserMenu {...user} memberRole={memberRole} />
				</div>
			</header>
			{children}
		</>
	);
}

/** From a page that belongs to no organization. */
function WayBack() {
	const t = useTranslations('common');
	const pathname = usePathname();
	if (pathname === ORGANIZATIONS_HREF) return null;
	const toList = pathname.startsWith(ORGANIZATIONS_HREF);
	return (
		<Link
			href={toList ? ORGANIZATIONS_HREF : '/'}
			className={buttonClasses({ variant: 'link' })}
		>
			<BackIcon className="size-[18px]" />
			{t(toList ? 'allOrganizations' : 'backToConsole')}
		</Link>
	);
}

function Navigation({
	realm,
	realms,
}: { readonly realm: string } & Pick<ConsoleShellProps, 'realms'>) {
	const t = useTranslations();
	const pathname = usePathname();
	const sections = SECTIONS.filter(
		([section]) => section !== 'members' || !isConsoleClient(realm),
	);
	const isOpen = (section: Section) =>
		pathname.startsWith(sectionHref(realm, section)) ||
		(section === 'applications' && pathname === newApplicationHref(realm));
	const openSection = SECTIONS.find(([section]) => isOpen(section))?.[0] ?? 'applications';
	const switcher = { realms, current: realm, section: openSection };
	const links = sections.map(([section, SectionIcon]) => {
		const open = isOpen(section);
		return (
			<Link
				key={section}
				href={sectionHref(realm, section)}
				aria-current={open ? 'page' : undefined}
				className={buttonClasses({
					variant: 'link',
					className:
						'mx-0 justify-start font-normal text-muted-foreground aria-[current]:bg-muted aria-[current]:font-medium aria-[current]:text-foreground',
				})}
			>
				<SectionIcon
					className="size-[18px] flex-none md:max-lg:hidden"
					weight={open ? 'fill' : 'regular'}
				/>
				{t(`nav.${section}`)}
			</Link>
		);
	});
	return (
		<>
			<RealmSwitcher {...switcher} className="w-52 max-md:hidden" />
			<nav aria-label={t('common.sections')} className="flex gap-1 max-md:hidden">
				{links}
			</nav>
			<Button variant="outline" className="ml-auto md:hidden" popoverTarget="console-menu">
				<MenuIcon className="size-[18px] flex-none" />
				{t('common.menu')}
			</Button>
			{/* The key closes the menu after a link is followed. */}
			<div
				key={pathname}
				id="console-menu"
				popover="auto"
				className="fixed inset-auto top-[68px] right-5 m-0 w-64 rounded-xl border border-border bg-background p-3 text-foreground shadow-lg md:hidden"
			>
				<RealmSwitcher {...switcher} className="mb-3 w-full" />
				<nav aria-label={t('common.sections')} className="flex flex-col">
					{links}
				</nav>
			</div>
		</>
	);
}
