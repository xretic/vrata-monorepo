// SPDX-License-Identifier: Apache-2.0
import { realmSlug, roleOrderRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

const path = z.object({ realm: realmSlug });

export function PUT(request: Request, { params }: RouteContext<'/api/realms/[realm]/role-order'>) {
	return respond(async () => {
		const { realm } = parse(path, await params);
		const input = await readWrite(roleOrderRequest, request);
		return (await getAdminApi()).arrangeRoles(realm, input);
	});
}
