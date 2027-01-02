// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { NewApplicationPage } from '../../../../_pages/new-application';
import { isConsoleClient } from '../../../../entities/client';
import { openRealm } from '../../../../server/admin-api';
import { siteApiUrl } from '../../../../server/config';
import { pathParams } from '../../../../server/params';
import { may } from '../../../../shared/lib/administrator';
import { sectionHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/new-application'>) {
	const { realm } = await pathParams(path, params);
	// Only saves a pointless form; admin-api checks the permission itself.
	const open = (await openRealm(realm)).realm;
	if (!may(open, 'manage_applications') || isConsoleClient(realm))
		redirect(sectionHref(realm, 'applications'));
	return <NewApplicationPage realm={realm} apiUrl={siteApiUrl(realm)} />;
}
