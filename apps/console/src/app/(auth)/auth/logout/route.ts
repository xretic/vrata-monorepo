// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import { AdminApiError } from '../../../../server/admin-api/admin-api';
import { signOut } from '../../../../server/auth';
import { readWrite, respond } from '../../../../server/bff';
import { isDemo } from '../../../../server/config';

/** A POST from our own pages only, so that no other site can sign an administrator out. */
export function POST(request: Request) {
  return respond(async () => {
    await readWrite(z.strictObject({}), request);
    const redirectTo = isDemo() ? '/' : await signOut();
    // Says so, and a second click tries the idp again.
    if (redirectTo === undefined) throw new AdminApiError('unavailable');
    return { redirectTo };
  });
}
