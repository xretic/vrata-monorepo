// SPDX-License-Identifier: Apache-2.0
import { ownProfileRequest } from '@vrata/contracts/admin';
import { getAdminApi } from '../../../server/admin-api';
import { readWrite, respond } from '../../../server/bff';

export function PUT(request: Request) {
	return respond(async () => {
		const input = await readWrite(ownProfileRequest, request);
		await (await getAdminApi()).updateMe(input);
		return { result: 'done' };
	});
}
