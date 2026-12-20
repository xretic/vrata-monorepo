// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { NoApplications } from '../../../../_pages/applications';
import { openPage, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { applicationHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

/** Opens the first application, so there is always something to look at. */
export default async function Page({ params }: PageProps<'/realms/[realm]/applications'>) {
  const { realm } = await pathParams(path, params);
  const { api } = await openPage();
  const { items } = await orNotFound(api.listClients(realm));
  const first = items[0];
  if (first !== undefined) redirect(applicationHref(realm, first.clientId));
  return <NoApplications />;
}
