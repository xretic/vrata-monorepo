// SPDX-License-Identifier: Apache-2.0
import { avatarUploadRequest, clientIdParam, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, clientId: clientIdParam });
type Context = RouteContext<'/api/realms/[realm]/clients/[clientId]/avatar'>;

export function PUT(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, clientId } = parse(path, await params);
		const { image } = await readWrite(avatarUploadRequest, request);
		return (await getAdminApi()).setAvatar({ type: 'client', realm, id: clientId }, image);
	});
}

export function DELETE(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, clientId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).setAvatar({ type: 'client', realm, id: clientId }, null);
	});
}
