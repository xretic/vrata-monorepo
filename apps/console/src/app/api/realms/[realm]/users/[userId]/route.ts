// SPDX-License-Identifier: Apache-2.0
import { realmSlug, userIdParam, userUpdateRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../server/bff';

const path = z.object({ realm: realmSlug, userId: userIdParam });

export function PUT(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/users/[userId]'>,
) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		const input = await readWrite(userUpdateRequest, request);
		return (await getAdminApi()).updateUser(realm, userId, input);
	});
}
