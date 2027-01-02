// SPDX-License-Identifier: Apache-2.0
import { realmSlug, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, userId: userIdParam });

export function DELETE(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/users/[userId]/mfa'>,
) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).removeUserFactors(realm, userId);
	});
}
