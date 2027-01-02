// SPDX-License-Identifier: Apache-2.0
import { realmSlug, rolesUpdateRequest, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, userId: userIdParam });

export function PUT(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/users/[userId]/roles'>,
) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		const { roles } = await readWrite(rolesUpdateRequest, request);
		return (await getAdminApi()).setUserRoles(realm, userId, roles);
	});
}
