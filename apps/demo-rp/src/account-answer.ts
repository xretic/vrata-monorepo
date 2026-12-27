// SPDX-License-Identifier: Apache-2.0
// What our own forms and our own server say to each other. Vrata's answers stay on the server.
import { z } from 'zod';

/** Refusals a person can do something about; everything else is `unavailable`. */
export const refusal = z.enum([
	'invalid_credentials',
	'invalid_request',
	'invalid_session',
	'invalid_token',
	'not_found',
	'rate_limited',
	'weak_password',
]);

export const accountAnswer = z.union([
	z.object({ redirectTo: z.literal('/') }),
	/** A second factor is due. With `key` the person has to set up an authenticator app first. */
	z.object({ codeNeeded: z.literal(true), key: z.string().optional() }),
	z.object({ done: z.enum(['check_inbox', 'email_verified', 'password_changed']) }),
	z.object({ error: z.enum([...refusal.options, 'unavailable']) }),
]);
export type AccountAnswer = z.infer<typeof accountAnswer>;
