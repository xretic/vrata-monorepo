// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { OrganizationsPage } from '../../_pages/organizations';
import { listOpenRealms, openPage } from '../../server/admin-api';
import { Shell } from '../shell';

/** Anything else is a link that somebody has changed: the list starts at the beginning. */
const query = z.object({ after: realmSlug.optional().catch(undefined) });

export default async function Page({ searchParams }: PageProps<'/organizations'>) {
	const { after } = query.parse(await searchParams);
	const { api, me } = await openPage();
	const [realms, invitations] = await Promise.all([
		listOpenRealms(after),
		api.listReceivedInvitations(),
	]);
	return (
		<Shell>
			<OrganizationsPage
				realms={realms.items}
				next={realms.next}
				invitations={invitations.items}
				canCreate={me.canCreateRealms}
				email={me.account?.email}
				emailVerified={me.account?.emailVerified ?? true}
			/>
		</Shell>
	);
}
