// SPDX-License-Identifier: Apache-2.0
import { clientIdParam, clientUpdateRequest, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../server/bff';

const path = z.object({ realm: realmSlug, clientId: clientIdParam });

export function PUT(
  request: Request,
  { params }: RouteContext<'/api/realms/[realm]/clients/[clientId]'>,
) {
  return respond(async () => {
    const { realm, clientId } = parse(path, await params);
    const input = await readWrite(clientUpdateRequest, request);
    return (await getAdminApi()).updateClient(realm, clientId, input);
  });
}
