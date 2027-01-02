// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { OrganizationSettingsPage } from '../../../../_pages/organization-settings';
import { isConsoleClient } from '../../../../entities/client';
import { openRealm } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { sectionHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/settings'>) {
	const { realm: slug } = await pathParams(path, params);
	// That realm belongs to the configuration of the installation.
	if (isConsoleClient(slug)) redirect(sectionHref(slug, 'applications'));
	const { realm } = await openRealm(slug);
	return <OrganizationSettingsPage realm={realm} />;
}
