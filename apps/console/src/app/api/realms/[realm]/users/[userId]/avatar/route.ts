// SPDX-License-Identifier: Apache-2.0
import { avatarUploadRequest, realmSlug, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, userId: userIdParam });
type Context = RouteContext<'/api/realms/[realm]/users/[userId]/avatar'>;

export function PUT(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		const { image } = await readWrite(avatarUploadRequest, request);
		return (await getAdminApi()).setAvatar({ type: 'user', realm, id: userId }, image);
	});
}

export function DELETE(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm, userId } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).setAvatar({ type: 'user', realm, id: userId }, null);
	});
}
