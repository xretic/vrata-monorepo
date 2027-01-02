// SPDX-License-Identifier: Apache-2.0
import { avatarUploadRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../server/admin-api';
import { readWrite, respond } from '../../../../server/bff';

export function PUT(request: Request) {
	return respond(async () => {
		const { image } = await readWrite(avatarUploadRequest, request);
		return (await getAdminApi()).setAvatar({ type: 'me' }, image);
	});
}

export function DELETE(request: Request) {
	return respond(async () => {
		await readWrite(z.strictObject({}), request);
		return (await getAdminApi()).setAvatar({ type: 'me' }, null);
	});
}
