// SPDX-License-Identifier: Apache-2.0
import { realmSlug, roleIdParam, roleUpdateRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../server/bff';

const path = z.object({ realm: realmSlug, roleId: roleIdParam });
type Context = RouteContext<'/api/realms/[realm]/roles/[roleId]'>;

export function PUT(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, roleId } = parse(path, await params);
		const input = await readWrite(roleUpdateRequest, request);
		return (await getAdminApi()).updateRole(realm, roleId, input);
	});
}

export function DELETE(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, roleId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).deleteRole(realm, roleId);
	});
}
