// SPDX-License-Identifier: Apache-2.0
import { auditQuery, realmSlug } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { AuditPage } from '../../../../_pages/audit';
import { openRealm, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { may } from '../../../../shared/lib/administrator';
import { sectionHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/audit'>) {
	const { realm } = await pathParams(path, params);
	const { api, realm: open } = await openRealm(realm);
	if (!may(open, 'view_audit')) redirect(sectionHref(realm, 'applications'));
	const initial = await orNotFound(api.queryAudit(realm, auditQuery.parse({})));
	return <AuditPage realm={realm} initial={initial} />;
}
