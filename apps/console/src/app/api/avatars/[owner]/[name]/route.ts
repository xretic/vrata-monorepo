// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, respondPicture } from '../../../../../server/bff';

const path = z.object({ owner: realmSlug, name: z.string().regex(/^[\w-]{43}\.(webp|png|jpg)$/) });

/** Pictures come from our own address: the CSP of the console allows no other (SEC-WEB-01). */
export function GET(_request: Request, { params }: RouteContext<'/api/avatars/[owner]/[name]'>) {
	return respondPicture(async () => {
		const { owner, name } = parse(path, await params);
		return (await getAdminApi()).readAvatar(owner, name);
	});
}
