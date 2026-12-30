// SPDX-License-Identifier: Apache-2.0
import { auditQuery, realmSlug, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { UserPage } from '../../../../../_pages/user';
import { openRealm, orNotFound } from '../../../../../server/admin-api';
import { pathParams } from '../../../../../server/params';

const path = z.object({ realm: realmSlug, userId: userIdParam });

export default async function Page({ params }: PageProps<'/realms/[realm]/users/[userId]'>) {
	const { realm, userId } = await pathParams(path, params);
	const { api, realm: open } = await openRealm(realm);
	const recent = auditQuery.parse({ limit: 10, targetType: 'user', targetId: userId });
	const [user, events] = await Promise.all([
		orNotFound(api.getUser(realm, userId)),
		orNotFound(api.queryAudit(realm, recent)),
	]);
	return <UserPage realm={realm} user={user} events={events.items} canWrite={open.canWrite} />;
}
