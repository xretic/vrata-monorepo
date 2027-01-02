// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';
import { describeAdministrator, listOpenRealms, openPage } from '../server/admin-api';
import { legalUrl } from '../server/config';
import { getLocale, getTheme } from '../shared/i18n/server';
import type { OpenRealm } from '../shared/lib/administrator';
import { ConsoleShell } from '../widgets/console-shell';

export interface ShellProps {
	/** Absent on pages that belong to no organization. */
	readonly realm?: OpenRealm;
	readonly children: ReactNode;
}

/** The frame of every page behind the sign-in, with what it needs from the server. */
export async function Shell({ realm, children }: ShellProps) {
	const [{ me }, { items }, locale, theme] = await Promise.all([
		openPage(),
		listOpenRealms(),
		getLocale(),
		getTheme(),
	]);
	// The open one may be on a later page of an operator's list.
	const listed = realm === undefined || items.some(({ slug }) => slug === realm.slug);
	const realms = listed ? items : [realm, ...items];
	return (
		<ConsoleShell
			realm={realm?.slug}
			realms={realms}
			locale={locale}
			theme={theme}
			legalUrl={legalUrl()}
			administrator={describeAdministrator(me)}
		>
			{children}
		</ConsoleShell>
	);
}
