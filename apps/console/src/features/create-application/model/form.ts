// SPDX-License-Identifier: Apache-2.0
import { clientIdParam, type ClientCreateRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { redirectUriProblem } from '../../../entities/client';

/** What the form asks, in the administrator's words. Issue messages are codes, not texts. */
export const newApplicationSchema = z
  .object({
    kind: z.enum(['server', 'public', 'service']),
    name: z.string().trim().min(1).max(100),
    clientId: clientIdParam,
    uri: z.string().trim(),
    ownApp: z.boolean(),
  })
  .superRefine(({ kind, uri }, ctx) => {
    if (kind === 'service') return;
    const problem = redirectUriProblem(uri);
    if (problem !== undefined) ctx.addIssue({ code: 'custom', message: problem, path: ['uri'] });
  });
export type NewApplication = z.infer<typeof newApplicationSchema>;

/** What admin-api needs to know. A service has no user, so it asks nobody for consent. */
export function toCreateRequest(input: NewApplication): ClientCreateRequest {
  const { kind, name, clientId, uri, ownApp } = input;
  const service = kind === 'service';
  return {
    clientId,
    name,
    type: kind === 'public' ? 'public' : 'confidential',
    firstParty: service || ownApp,
    redirectUris: service ? [] : [uri],
    postLogoutRedirectUris: [],
    grantTypes: service ? ['client_credentials'] : ['authorization_code', 'refresh_token'],
  };
}
