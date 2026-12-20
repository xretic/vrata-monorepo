// SPDX-License-Identifier: Apache-2.0
import { realmSlug, userSearchQuery } from '@vrata/contracts/admin';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, parseQuery, respond } from '../../../../../server/bff';

export function GET(request: Request, { params }: RouteContext<'/api/realms/[realm]/users'>) {
  return respond(async () => {
    const realm = parse(realmSlug, (await params).realm);
    const query = parseQuery(userSearchQuery, request);
    return (await getAdminApi()).searchUsers(realm, query);
  });
}
