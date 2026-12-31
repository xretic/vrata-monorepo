// SPDX-License-Identifier: Apache-2.0
import { invitationIdParam, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../server/bff';

const path = z.object({ realm: realmSlug, invitationId: invitationIdParam });

export function DELETE(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/invitations/[invitationId]'>,
) {
	return respond(async () => {
		const { realm, invitationId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).withdrawInvitation(realm, invitationId);
	});
}
