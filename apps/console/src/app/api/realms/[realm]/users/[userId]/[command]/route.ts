// SPDX-License-Identifier: Apache-2.0
import { realmSlug, userIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { getAdminApi } from '../../../../../../../server/admin-api';
import { parse, readWrite, respond } from '../../../../../../../server/bff';

const path = z.object({
  realm: realmSlug,
  userId: userIdParam,
  command: z.enum(['disable', 'enable', 'revoke-sessions']),
});

export function POST(
  request: Request,
  { params }: RouteContext<'/api/realms/[realm]/users/[userId]/[command]'>,
) {
  return respond(async () => {
    const { realm, userId, command } = parse(path, await params);
    await readWrite(z.strictObject({}), request);
    return (await getAdminApi()).commandUser(realm, userId, command);
  });
}
