// SPDX-License-Identifier: Apache-2.0
import { auditQuery, realmSlug, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { UserPage } from '../../../../../_pages/user';
import { isConsoleClient } from '../../../../../entities/client';
import { openRealm, orNotFound } from '../../../../../server/admin-api';
import { pathParams } from '../../../../../server/params';
import { may } from '../../../../../shared/lib/administrator';

const path = z.object({ realm: realmSlug, userId: userIdParam });

export default async function Page({ params }: PageProps<'/realms/[realm]/users/[userId]'>) {
	const { realm, userId } = await pathParams(path, params);
	const { api, realm: open } = await openRealm(realm);
	const recent = auditQuery.parse({ limit: 10, targetType: 'user', targetId: userId });
	// The people of the console have no roles of an organization.
	const withRoles = !isConsoleClient(realm) && may(open, 'manage_users');
	const [user, events, roles] = await Promise.all([
		orNotFound(api.getUser(realm, userId)),
		may(open, 'view_audit') ? orNotFound(api.queryAudit(realm, recent)) : undefined,
		withRoles ? orNotFound(api.listRoles(realm, 'users')) : undefined,
	]);
	return <UserPage realm={open} user={user} events={events?.items} roles={roles?.items ?? []} />;
}
