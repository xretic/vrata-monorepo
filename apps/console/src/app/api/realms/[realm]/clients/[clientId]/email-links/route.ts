// SPDX-License-Identifier: Apache-2.0
import { clientEmailLinksRequest, clientIdParam, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, clientId: clientIdParam });

/** SEC-API-06: the pages of the site that links in e-mails lead to. */
export function PUT(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/clients/[clientId]/email-links'>,
) {
	return respond(async () => {
		const { realm, clientId } = parse(path, await params);
		const pages = await readWrite(clientEmailLinksRequest, request);
		return (await getAdminApi()).setClientEmailLinks(realm, clientId, pages);
	});
}
