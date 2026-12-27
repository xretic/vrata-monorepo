// SPDX-License-Identifier: Apache-2.0
// Headless sign-in API (ADR-0022): JSON between the backend of a site and the idp, under
// /realms/{realm}/api/v1/*. The site authenticates with its client credentials (HTTP Basic). No
// body names a realm or an organization: the credentials decide it (SEC-API-01), and an unknown
// field is refused. Later versions may add fields to the answers (ADR-0016).

import { z } from 'zod';
import { clientAddress, passwordLoginRequest } from './interaction.js';

/** What a site may ask for; `openid` always, so that it gets an ID token to check. */
const SCOPES: ReadonlySet<string> = new Set(['openid', 'offline_access', 'profile', 'email']);

const scope = z
	.string()
	.max(255)
	.refine(
		(value) => {
			const items = value.split(' ');
			return items.includes('openid') && items.every((item) => SCOPES.has(item));
		},
		{ error: 'must contain openid and only supported scopes' },
	);

/** POST …/sign-in. */
export const headlessSignInRequest = z.strictObject({
	...passwordLoginRequest.shape,
	/** The address of the user, for limits and the audit log only (SEC-API-05). */
	user_ip: clientAddress,
	scope: scope.default('openid'),
	/** SEC-API-03: base64url of a SHA-256 value. The site keeps the verifier. */
	code_challenge: z.string().regex(/^[\w-]{43}$/),
	code_challenge_method: z.literal('S256'),
});
export type HeadlessSignInRequest = z.infer<typeof headlessSignInRequest>;

/** Never tokens (SEC-API-03): the site redeems the code at the token endpoint within 60 seconds. */
export const headlessSignedIn = z.strictObject({ authorization_code: z.string().max(255) });
export type HeadlessSignedIn = z.infer<typeof headlessSignedIn>;

export const HEADLESS_ERRORS = [
	'invalid_request',
	/** Wrong client credentials for this realm, whatever is wrong about them (SEC-API-01). */
	'invalid_client',
	/** The client is not registered for the authorization code grant. */
	'unauthorized_client',
	'invalid_credentials',
	/** The password was right and a second factor is due. */
	'insufficient_authorization',
	'rate_limited',
] as const;
export type HeadlessErrorCode = (typeof HEADLESS_ERRORS)[number];
export const headlessError = z.strictObject({ error: z.enum(HEADLESS_ERRORS) });
export type HeadlessError = z.infer<typeof headlessError>;
