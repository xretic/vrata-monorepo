// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { RolesPage } from '../../../../_pages/roles';
import { isConsoleClient } from '../../../../entities/client';
import { openRealm, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { sectionHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/roles'>) {
	const { realm: slug } = await pathParams(path, params);
	// The roles of operators are fixed.
	if (isConsoleClient(slug)) redirect(sectionHref(slug, 'applications'));
	const { api, realm } = await openRealm(slug);
	const roles = await orNotFound(api.listRoles(slug));
	return <RolesPage realm={realm} roles={roles.items} />;
}
