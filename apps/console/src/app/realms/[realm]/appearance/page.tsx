// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { AppearancePage } from '../../../../_pages/appearance';
import { openPage, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/appearance'>) {
	const { realm } = await pathParams(path, params);
	const { api, me } = await openPage();
	const branding = await orNotFound(api.getBranding(realm));
	return <AppearancePage key={realm} realm={realm} branding={branding} canWrite={me.canWrite} />;
}
