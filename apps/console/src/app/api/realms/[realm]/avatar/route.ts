// SPDX-License-Identifier: Apache-2.0
import { avatarUploadRequest, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

const path = z.object({ realm: realmSlug });
type Context = RouteContext<'/api/realms/[realm]/avatar'>;

export function PUT(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm } = parse(path, await params);
		const { image } = await readWrite(avatarUploadRequest, request);
		return (await getAdminApi()).setAvatar({ type: 'realm', realm }, image);
	});
}

export function DELETE(request: Request, { params }: Context) {
	return respond(async () => {
		const { realm } = parse(path, await params);
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).setAvatar({ type: 'realm', realm }, null);
	});
}
