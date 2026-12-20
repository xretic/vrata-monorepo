// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { realmSlug } from '@vrata/contracts/admin';
import { readJsonWrite } from '@vrata/next-kit';
import type { z } from 'zod';
import { getConfig } from './config';
import { forwardAccountAction } from './idp';

/**
 * A route handler for an action from an e-mail link. It checks where the request comes from and
 * its shape (SEC-SESS-03), then the idp decides (SEC-WEB-05).
 */
export function accountRoute(
  action: Parameters<typeof forwardAccountAction>[1],
  input: z.ZodType<object>,
  accepted: z.ZodType<object>,
) {
  return async (request: Request, { params }: { params: Promise<{ realm: string }> }) => {
    const headers = { 'Cache-Control': 'no-store' };
    const realm = realmSlug.safeParse((await params).realm);
    if (!realm.success) {
      return Response.json({ error: 'not_found' }, { status: 404, headers });
    }
    const body = await readJsonWrite(request, getConfig().publicAuthUrl, input);
    if (!body.ok) {
      const status = body.error === 'forbidden' ? 403 : 400;
      return Response.json({ error: 'invalid_request' }, { status, headers });
    }
    return forwardAccountAction(realm.data, action, body.value, accepted);
  };
}
