// SPDX-License-Identifier: Apache-2.0
import { invitationIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

const path = z.object({ invitationId: invitationIdParam, answer: z.enum(['accept', 'decline']) });

export function POST(
	request: Request,
	{ params }: RouteContext<'/api/invitations/[invitationId]/[answer]'>,
) {
	return respond(async () => {
		const { invitationId, answer } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).answerInvitation(invitationId, answer);
	});
}
