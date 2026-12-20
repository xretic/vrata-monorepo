// SPDX-License-Identifier: Apache-2.0
import { auditQuery, realmSlug } from '@vrata/contracts/admin';
import { getAdminApi } from '../../../../../server/admin-api';
import { parse, parseQuery, respond } from '../../../../../server/bff';

export function GET(request: Request, { params }: RouteContext<'/api/realms/[realm]/audit'>) {
  return respond(async () => {
    const realm = parse(realmSlug, (await params).realm);
    const query = parseQuery(auditQuery, request);
    return (await getAdminApi()).queryAudit(realm, query);
  });
}
