// SPDX-License-Identifier: Apache-2.0
import { memberUpdateRequest, realmSlug, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../server/bff';

const path = z.object({ realm: realmSlug, userId: userIdParam });
type Context = RouteContext<'/api/realms/[realm]/members/[userId]'>;

export function PUT(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		const { role } = await readWrite(memberUpdateRequest, request);
		return (await getAdminApi()).setMemberRole(realm, userId, role);
	});
}

export function DELETE(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).removeMember(realm, userId);
	});
}
