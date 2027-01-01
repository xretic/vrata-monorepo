// SPDX-License-Identifier: Apache-2.0
import { clientIdParam, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { ApplicationPage } from '../../../../../_pages/application';
import { openPage, orNotFound } from '../../../../../server/admin-api';
import { siteApiUrl } from '../../../../../server/config';
import { pathParams } from '../../../../../server/params';

const path = z.object({ realm: realmSlug, clientId: clientIdParam });

export default async function Page({
	params,
}: PageProps<'/realms/[realm]/applications/[clientId]'>) {
	const { realm, clientId } = await pathParams(path, params);
	const { api, me } = await openPage();
	const client = await orNotFound(api.getClient(realm, clientId));
	return (
		<ApplicationPage
			realm={realm}
			client={client}
			apiUrl={siteApiUrl(realm)}
			canWrite={me.canWrite}
		/>
	);
}
