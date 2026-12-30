// SPDX-License-Identifier: Apache-2.0
import { SettingsPage } from '../../_pages/settings';
import { describeAdministrator, listOpenRealms, openPage } from '../../server/admin-api';
import { getLocale, getTheme } from '../../shared/i18n/server';
import { Shell } from '../shell';

export default async function Page() {
	const [{ me }, { items: realms }, locale, theme] = await Promise.all([
		openPage(),
		listOpenRealms(),
		getLocale(),
		getTheme(),
	]);
	return (
		<Shell>
			<SettingsPage
				administrator={describeAdministrator(me)}
				realms={realms}
				locale={locale}
				theme={theme}
			/>
		</Shell>
	);
}
