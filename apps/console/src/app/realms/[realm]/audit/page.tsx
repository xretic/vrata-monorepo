// SPDX-License-Identifier: Apache-2.0
import { auditQuery, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { AuditPage } from '../../../../_pages/audit';
import { openPage, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/audit'>) {
  const { realm } = await pathParams(path, params);
  const { api } = await openPage();
  const initial = await orNotFound(api.queryAudit(realm, auditQuery.parse({})));
  return <AuditPage realm={realm} initial={initial} />;
}
