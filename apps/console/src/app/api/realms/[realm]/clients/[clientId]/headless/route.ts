// SPDX-License-Identifier: Apache-2.0
import { clientHeadlessRequest, clientIdParam, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, clientId: clientIdParam });

/** SEC-API-02: lets the application call the headless sign-in API, or stops it. */
export function PUT(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/clients/[clientId]/headless'>,
) {
	return respond(async () => {
		const { realm, clientId } = parse(path, await params);
		const { enabled } = await readWrite(clientHeadlessRequest, request);
		return (await getAdminApi()).setClientHeadless(realm, clientId, enabled);
	});
}
