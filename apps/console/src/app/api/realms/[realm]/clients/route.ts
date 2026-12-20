// SPDX-License-Identifier: Apache-2.0
import { clientCreateRequest, realmSlug } from '@vrata/contracts/admin';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../server/bff';

export function POST(request: Request, { params }: RouteContext<'/api/realms/[realm]/clients'>) {
  return respond(async () => {
    const realm = parse(realmSlug, (await params).realm);
    const input = await readWrite(clientCreateRequest, request);
    return (await getAdminApi()).createClient(realm, input);
  });
}
