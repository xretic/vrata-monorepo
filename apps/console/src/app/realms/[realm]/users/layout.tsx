// SPDX-License-Identifier: Apache-2.0
import { realmSlug, userSearchQuery } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { UsersLayout } from '../../../../_pages/users';
import { openRealm, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { may } from '../../../../shared/lib/administrator';
import { sectionHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

export default async function Layout({ params, children }: LayoutProps<'/realms/[realm]/users'>) {
	const { realm } = await pathParams(path, params);
	const { api, realm: open } = await openRealm(realm);
	if (!may(open, 'view_users')) redirect(sectionHref(realm, 'applications'));
	const initial = await orNotFound(api.searchUsers(realm, userSearchQuery.parse({})));
	return (
		<UsersLayout realm={realm} initial={initial}>
			{children}
		</UsersLayout>
	);
}
