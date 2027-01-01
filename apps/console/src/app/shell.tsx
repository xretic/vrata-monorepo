// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';
import { describeAdministrator, openPage } from '../server/admin-api';
import { getLocale, getTheme } from '../shared/i18n/server';
import { ConsoleShell } from '../widgets/console-shell';

export interface ShellProps {
	/** Absent on pages that belong to no organization. */
	readonly realm?: string;
	readonly children: ReactNode;
}

/** The frame of every page behind the sign-in, with what it needs from the server. */
export async function Shell({ realm, children }: ShellProps) {
	const [context, locale, theme] = await Promise.all([openPage(), getLocale(), getTheme()]);
	const [administrator, { items: realms }] = await Promise.all([
		describeAdministrator(context),
		context.api.listRealms(),
	]);
	return (
		<ConsoleShell
			realm={realm}
			realms={realms}
			locale={locale}
			theme={theme}
			administrator={administrator}
		>
			{children}
		</ConsoleShell>
	);
}
