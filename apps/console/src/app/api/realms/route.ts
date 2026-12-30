// SPDX-License-Identifier: Apache-2.0
import { realmCreateRequest } from '@vrata/contracts/admin';
import { getAdminApi } from '../../../server/admin-api';
import { readWrite, respond } from '../../../server/bff';

export function POST(request: Request) {
	return respond(async () => {
		const input = await readWrite(realmCreateRequest, request);
		return (await getAdminApi()).createRealm(input);
	});
}
