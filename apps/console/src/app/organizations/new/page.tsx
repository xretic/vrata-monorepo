// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { NewOrganizationPage } from '../../../_pages/new-organization';
import { openPage } from '../../../server/admin-api';
import { ORGANIZATIONS_HREF } from '../../../shared/lib/links';
import { Shell } from '../../shell';

export default async function Page() {
	// Only saves a pointless form; admin-api checks the permission itself.
	const { me } = await openPage();
	if (!me.canCreateRealms) redirect(ORGANIZATIONS_HREF);
	return (
		<Shell>
			<NewOrganizationPage />
		</Shell>
	);
}
