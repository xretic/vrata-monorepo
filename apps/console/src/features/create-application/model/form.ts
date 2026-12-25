// SPDX-License-Identifier: Apache-2.0
import { clientIdParam, type ClientCreateRequest } from '@vrata/contracts/admin';
import { z } from 'zod';
import { redirectUriProblem } from '../../../entities/client';

/**
 * What the form asks, in the administrator's words. Issue messages are codes, not texts. There is no
 * choice for a service without a user: admin-api refuses `client_credentials` until the idp offers it.
 */
export const newApplicationSchema = z
	.object({
		kind: z.enum(['server', 'public']),
		name: z.string().trim().min(1).max(100),
		clientId: clientIdParam,
		uri: z.string().trim(),
		ownApp: z.boolean(),
	})
	.superRefine(({ uri }, ctx) => {
		const problem = redirectUriProblem(uri);
		if (problem !== undefined)
			ctx.addIssue({ code: 'custom', message: problem, path: ['uri'] });
	});
export type NewApplication = z.infer<typeof newApplicationSchema>;

/** What admin-api needs to know. */
export function toCreateRequest(input: NewApplication): ClientCreateRequest {
	const { kind, name, clientId, uri, ownApp } = input;
	return {
		clientId,
		name,
		type: kind === 'public' ? 'public' : 'confidential',
		firstParty: ownApp,
		redirectUris: [uri],
		postLogoutRedirectUris: [],
		grantTypes: ['authorization_code', 'refresh_token'],
	};
}
