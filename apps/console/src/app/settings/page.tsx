// SPDX-License-Identifier: Apache-2.0
import { SettingsPage } from '../../_pages/settings';
import { describeAdministrator, openPage } from '../../server/admin-api';
import { getLocale, getTheme } from '../../shared/i18n/server';
import { Shell } from '../shell';

export default async function Page() {
	const [context, locale, theme] = await Promise.all([openPage(), getLocale(), getTheme()]);
	return (
		<Shell>
			<SettingsPage
				administrator={await describeAdministrator(context)}
				locale={locale}
				theme={theme}
			/>
		</Shell>
	);
}
