// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { describeAdministrator, openPage } from '../../../server/admin-api';
import { pathParams } from '../../../server/params';
import { getLocale, getTheme } from '../../../shared/i18n/server';
import { ConsoleShell } from '../../../widgets/console-shell';

const path = z.object({ realm: realmSlug });

export default async function Layout({ params, children }: LayoutProps<'/realms/[realm]'>) {
	const [{ realm }, locale, theme] = await Promise.all([
		pathParams(path, params),
		getLocale(),
		getTheme(),
	]);
	const context = await openPage();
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
