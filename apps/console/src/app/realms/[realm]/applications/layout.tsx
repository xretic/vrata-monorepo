// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { ApplicationsLayout } from '../../../../_pages/applications';
import { openRealm, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { may } from '../../../../shared/lib/administrator';

const path = z.object({ realm: realmSlug });

export default async function Layout({
	params,
	children,
}: LayoutProps<'/realms/[realm]/applications'>) {
	const { realm } = await pathParams(path, params);
	const { api, realm: open } = await openRealm(realm);
	const { items } = await orNotFound(api.listClients(realm));
	return (
		<ApplicationsLayout
			realm={realm}
			clients={items}
			canWrite={may(open, 'manage_applications')}
		>
			{children}
		</ApplicationsLayout>
	);
}
