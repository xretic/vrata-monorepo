// SPDX-License-Identifier: Apache-2.0
import { realmSlug, userSearchQuery } from '@vrata/contracts/admin';
import { z } from 'zod';
import { UsersLayout } from '../../../../_pages/users';
import { openPage, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';

const path = z.object({ realm: realmSlug });

export default async function Layout({ params, children }: LayoutProps<'/realms/[realm]/users'>) {
  const { realm } = await pathParams(path, params);
  const { api } = await openPage();
  const initial = await orNotFound(api.searchUsers(realm, userSearchQuery.parse({})));
  return (
    <UsersLayout realm={realm} initial={initial}>
      {children}
    </UsersLayout>
  );
}
