// SPDX-License-Identifier: Apache-2.0
// Interaction API (B1.11): JSON between the login pages and the idp, under
// /realms/{realm}/interaction/{uid}/api/*. Errors are one of a fixed set of codes (SEC-AUTH-03).

import { z } from 'zod';

/** POST …/api/password. The password limit stops multi-megabyte bodies; policy is 128. */
export const passwordLoginRequest = z.strictObject({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(4_096),
});
export type PasswordLoginRequest = z.infer<typeof passwordLoginRequest>;

/** POST …/api/consent and …/api/abort take an empty object. */
export const emptyRequest = z.strictObject({});

/** Successful steps answer with where the browser goes next (`location.assign`). */
export const interactionRedirect = z.strictObject({ redirectTo: z.string() });
export type InteractionRedirect = z.infer<typeof interactionRedirect>;

export const INTERACTION_ERRORS = [
  'invalid_request',
  'invalid_credentials',
  'interaction_expired',
  'rate_limited',
  'challenge_required',
  'not_found',
] as const;
export type InteractionErrorCode = (typeof INTERACTION_ERRORS)[number];
export const interactionError = z.strictObject({ error: z.enum(INTERACTION_ERRORS) });
export type InteractionError = z.infer<typeof interactionError>;

/** GET details (internal listener): what the login page needs to render the step. */
export const interactionDetails = z.strictObject({
  uid: z.string(),
  prompt: z.strictObject({
    name: z.string(),
    reasons: z.array(z.string()),
    missingScopes: z.array(z.string()),
    missingClaims: z.array(z.string()),
  }),
  client: z.strictObject({ clientId: z.string(), clientName: z.string().optional() }),
  params: z.strictObject({ scope: z.string().optional(), loginHint: z.string().optional() }),
});
export type InteractionDetails = z.infer<typeof interactionDetails>;
