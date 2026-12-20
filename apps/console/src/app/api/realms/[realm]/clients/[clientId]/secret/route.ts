// SPDX-License-Identifier: Apache-2.0
import { clientIdParam, realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({ realm: realmSlug, clientId: clientIdParam });

/** The answer holds the new secret, once. It is never cached or logged. */
export function POST(
  request: Request,
  { params }: RouteContext<'/api/realms/[realm]/clients/[clientId]/secret'>,
) {
  return respond(async () => {
    const { realm, clientId } = parse(path, await params);
    await readWrite(z.strictObject({}), request);
    return (await getAdminApi()).rotateSecret(realm, clientId);
  });
}
