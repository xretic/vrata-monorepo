// SPDX-License-Identifier: Apache-2.0
import { invitationCreateRequest, realmSlug } from '@vrata/contracts/admin';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

export function POST(
	request: Request,
	{ params }: RouteContext<'/api/realms/[realm]/invitations'>,
) {
	return respond(async () => {
		const realm = parse(realmSlug, (await params).realm);
		const input = await readWrite(invitationCreateRequest, request);
		return (await getAdminApi()).createInvitation(realm, input);
	});
}
