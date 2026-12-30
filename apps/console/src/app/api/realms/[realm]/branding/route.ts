// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { realmBrandingRequest } from '@vrata/contracts/branding';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

const path = z.object({ realm: realmSlug });

/** SEC-WEB-04: the look of the sign-in pages is checked data. */
export function PUT(request: Request, { params }: RouteContext<'/api/realms/[realm]/branding'>) {
	return respond(async () => {
		const { realm } = parse(path, await params);
		const branding = await readWrite(realmBrandingRequest, request);
		return (await getAdminApi()).setBranding(realm, branding);
	});
}
