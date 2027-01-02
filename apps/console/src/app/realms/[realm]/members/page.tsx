// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { MembersPage } from '../../../../_pages/members';
import { isConsoleClient } from '../../../../entities/client';
import { openRealm, orNotFound } from '../../../../server/admin-api';
import { pathParams } from '../../../../server/params';
import { may } from '../../../../shared/lib/administrator';
import { sectionHref } from '../../../../shared/lib/links';

const path = z.object({ realm: realmSlug });

export default async function Page({ params }: PageProps<'/realms/[realm]/members'>) {
	const { realm: slug } = await pathParams(path, params);
	// Operators are not members; `vrata admin` gives those roles.
	if (isConsoleClient(slug)) redirect(sectionHref(slug, 'applications'));
	const { api, me, realm } = await openRealm(slug);
	const canManage = may(realm, 'manage_members');
	const [members, roles, invitations] = await Promise.all([
		orNotFound(api.listMembers(slug)),
		canManage ? orNotFound(api.listRoles(slug)) : undefined,
		canManage ? orNotFound(api.listInvitations(slug)) : undefined,
	]);
	return (
		<MembersPage
			realm={realm}
			ownId={me.subject}
			members={members.items}
			roles={roles?.items ?? []}
			invitations={invitations?.items ?? []}
		/>
	);
}
