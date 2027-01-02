// SPDX-License-Identifier: Apache-2.0
import { realmSlug, roleCreateRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

const path = z.object({ realm: realmSlug });

export function POST(request: Request, { params }: RouteContext<'/api/realms/[realm]/roles'>) {
	return respond(async () => {
		const { realm } = parse(path, await params);
		const input = await readWrite(roleCreateRequest, request);
		return (await getAdminApi()).createRole(realm, input);
	});
}
