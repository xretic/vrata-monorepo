// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

export function POST(request: Request, { params }: RouteContext<'/api/realms/[realm]/leave'>) {
	return respond(async () => {
		const realm = parse(realmSlug, (await params).realm);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).leaveRealm(realm);
	});
}
