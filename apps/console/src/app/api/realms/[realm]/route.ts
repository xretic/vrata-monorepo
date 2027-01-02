// SPDX-License-Identifier: Apache-2.0
import { realmSlug, realmUpdateRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../server/bff';

const path = z.object({ realm: realmSlug });

export function PUT(request: Request, { params }: RouteContext<'/api/realms/[realm]'>) {
	return respond(async () => {
		const { realm } = parse(path, await params);
		const input = await readWrite(realmUpdateRequest, request);
		return (await getAdminApi()).updateRealm(realm, input);
	});
}
