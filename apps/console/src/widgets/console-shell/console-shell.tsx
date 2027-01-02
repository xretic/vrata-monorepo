// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	ApplicationsIcon,
	AuditIcon,
	BackIcon,
	Button,
	buttonClasses,
	cn,
	Logo,
	MenuIcon,
	RolesIcon,
	SettingsIcon,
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
import { may, type OpenRealm, type Right } from '../../shared/lib/administrator';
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
	['roles', RolesIcon],
	['audit', AuditIcon],
	['settings', SettingsIcon],
];

const FOR_ORGANIZATIONS: readonly Section[] = ['members', 'roles', 'settings'];
/** Everybody in the team sees the others. */
const NEEDED: Readonly<Partial<Record<Section, Right>>> = {
	users: 'view_users',
	audit: 'view_audit',
};

export interface ConsoleShellProps extends Omit<UserMenuProps, 'memberRole'> {
	/** Absent on pages that belong to no organization. */
	readonly realm: string | undefined;
	readonly realms: readonly OpenRealm[];
	readonly children: ReactNode;
}

export function ConsoleShell({ realm, realms, children, ...user }: ConsoleShellProps) {
	const memberRole = realms.find(({ slug }) => slug === realm)?.roles?.[0]?.name;
	// Inside an organization its sections stand beside the page; elsewhere there is nothing to put there.
	const inside = realm !== undefined;
	const withWayBack = usePathname() !== ORGANIZATIONS_HREF && !inside;
	return (
		<div
			className={cn(
				'min-h-dvh bg-canvas',
				inside && 'lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]',
			)}
		>
			<header
				className={cn(
					'flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-background px-4 py-2 sm:px-6',
					inside &&
						'lg:sticky lg:top-0 lg:h-dvh lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-y-5 lg:overflow-y-auto lg:border-b-0 lg:bg-transparent lg:p-3',
				)}
			>
				<div className={cn('flex', inside ? 'lg:px-2.5 lg:pt-3' : 'me-3')}>
					{/* On a phone the way back needs the room of the name. */}
					{withWayBack && (
						<span className="flex sm:hidden">
							<Logo signOnly />
						</span>
					)}
					<span className={cn('flex', withWayBack && 'max-sm:hidden')}>
						<Logo />
					</span>
				</div>
				{inside && <Navigation realm={realm} realms={realms} />}
				{withWayBack && <WayBack />}
				<div className={inside ? 'lg:mt-auto' : 'ms-auto'}>
					<UserMenu {...user} memberRole={memberRole} beside={inside} />
				</div>
			</header>
			<div
				className={
					inside
						? 'min-w-0 overflow-clip bg-background lg:my-2 lg:me-2 lg:rounded-2xl lg:border lg:border-border lg:shadow-raised'
						: undefined
				}
			>
				{children}
			</div>
		</div>
	);
}

/** From a page that belongs to no organization. */
function WayBack() {
	const t = useTranslations('common');
	const pathname = usePathname();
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
	const open = realms.find(({ slug }) => slug === realm);
	const sections = SECTIONS.filter(([section]) => {
		// That realm has operators instead of a team, and the installation decides about it.
		if (isConsoleClient(realm) && FOR_ORGANIZATIONS.includes(section)) return false;
		const right = NEEDED[section];
		return right === undefined || (open !== undefined && may(open, right));
	});
	const isOpen = (section: Section) =>
		pathname.startsWith(sectionHref(realm, section)) ||
		(section === 'applications' && pathname === newApplicationHref(realm));
	const openSection = SECTIONS.find(([section]) => isOpen(section))?.[0] ?? 'applications';
	const switcher = { realms, current: realm, section: openSection };
	const links = sections.map(([section, SectionIcon]) => {
		const isCurrent = isOpen(section);
		return (
			<Link
				key={section}
				href={sectionHref(realm, section)}
				aria-current={isCurrent ? 'page' : undefined}
				className={buttonClasses({
					variant: 'link',
					className:
						'mx-0 w-full justify-start gap-3 px-3 text-muted-foreground hover:text-foreground aria-[current]:border-border aria-[current]:bg-background aria-[current]:text-foreground aria-[current]:shadow-raised',
				})}
			>
				<SectionIcon
					className={cn('size-5 flex-none', isCurrent && 'text-primary')}
					weight={isCurrent ? 'fill' : 'regular'}
				/>
				{t(`nav.${section}`)}
			</Link>
		);
	});
	return (
		<>
			<div className="max-lg:hidden">
				<RealmSwitcher {...switcher} />
			</div>
			<nav aria-label={t('common.sections')} className="flex flex-col gap-1 max-lg:hidden">
				{links}
			</nav>
			<Button variant="outline" className="ms-auto lg:hidden" popoverTarget="console-menu">
				<MenuIcon className="size-[18px] flex-none" />
				{t('common.menu')}
			</Button>
			{/* The key closes the menu after a link is followed. */}
			<div
				key={pathname}
				id="console-menu"
				popover="auto"
				className="fixed inset-auto top-[68px] end-4 m-0 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-border bg-background p-3 text-foreground shadow-floating sm:end-6 lg:hidden"
			>
				<div className="mb-3">
					<RealmSwitcher {...switcher} />
				</div>
				<nav aria-label={t('common.sections')} className="flex flex-col gap-1">
					{links}
				</nav>
			</div>
		</>
	);
}
