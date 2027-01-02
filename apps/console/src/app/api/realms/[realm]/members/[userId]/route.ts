// SPDX-License-Identifier: Apache-2.0
import { realmSlug, rolesUpdateRequest, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../server/bff';

const path = z.object({ realm: realmSlug, userId: userIdParam });
type Context = RouteContext<'/api/realms/[realm]/members/[userId]'>;

export function PUT(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		const { roles } = await readWrite(rolesUpdateRequest, request);
		return (await getAdminApi()).setMemberRoles(realm, userId, roles);
	});
}

export function DELETE(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).removeMember(realm, userId);
	});
}
