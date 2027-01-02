// SPDX-License-Identifier: Apache-2.0
// Headless sign-in API (ADR-0022): JSON between the backend of a site and the idp, under
// /realms/{realm}/api/v1/*. The site authenticates with its client credentials (HTTP Basic). No
// body names a realm or an organization: the credentials decide it (SEC-API-01), and an unknown
// field is refused. Later versions may add fields to the answers (ADR-0016).

import { z } from 'zod';
import {
	clientAddress,
	passwordLoginRequest,
	passwordResetComplete,
	passwordResetRequest,
	registerRequest,
	totpRequest,
	verifyEmailRequest,
} from './interaction.js';

/** What a site may ask for; `openid` always, so that it gets an ID token to check. */
const SCOPES: ReadonlySet<string> = new Set([
	'openid',
	'offline_access',
	'profile',
	'email',
	'roles',
]);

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

/**
 * The password was right, but this sign-in needs a second factor. `auth_session` stands for it for ten
 * minutes: 256 random bits, worth nothing without the secret of the same site (SEC-API-04).
 */
export const headlessSecondFactor = z.strictObject({
	error: z.literal('insufficient_authorization'),
	auth_session: z.string().max(255),
	/** `enroll`: the user has no authenticator app yet and must set one up first. */
	second_factor: z.enum(['verify', 'enroll']),
});
export type HeadlessSecondFactor = z.infer<typeof headlessSecondFactor>;

/** What the idp stores behind an `auth_session`; never sent to anybody. */
export const headlessPendingSignIn = z.object({
	/** This name: the storage deletes rows by it. */
	accountId: z.string(),
	clientId: z.string(),
	signedInAt: z.number(),
	scope: z.string(),
	codeChallenge: z.string(),
	secondFactor: z.enum(['verify', 'enroll']),
	/** When it ends, in seconds. */
	exp: z.number(),
});
export type HeadlessPendingSignIn = z.infer<typeof headlessPendingSignIn>;

const secondStep = { auth_session: z.string().regex(/^[\w-]{43}$/), user_ip: clientAddress };

/** POST …/sign-in/totp: the code from the authenticator app. */
export const headlessTotpRequest = z.strictObject({ ...secondStep, ...totpRequest.shape });

/** POST …/sign-in/totp/enroll, answered with `totpEnrollment`. */
export const headlessTotpEnrollRequest = z.strictObject(secondStep);

/**
 * Accounts (B1.31): the bodies of the login pages and the address of the user. The answers are theirs
 * too: `registerAccepted`, `emailVerified`, `passwordChanged`, `weakPassword`.
 */
const userIp = { user_ip: clientAddress };
/** POST …/register. */
export const headlessRegisterRequest = registerRequest.extend(userIp);
/** POST …/verify-email. */
export const headlessVerifyEmailRequest = verifyEmailRequest.extend(userIp);
/** POST …/password-reset/request. */
export const headlessPasswordResetRequest = passwordResetRequest.extend(userIp);
/** POST …/password-reset/complete. */
export const headlessPasswordResetComplete = passwordResetComplete.extend(userIp);

export const HEADLESS_ERRORS = [
	'invalid_request',
	/** Wrong client credentials for this realm, whatever is wrong about them (SEC-API-01). */
	'invalid_client',
	/** The application has no pages for the links in e-mails: an administrator must set them. */
	'unauthorized_client',
	'invalid_credentials',
	/** Unknown, expired, used or revoked, or it belongs to another site: start again. */
	'invalid_session',
	/** The one-time token of a link is unknown, used, expired or of another organization. */
	'invalid_token',
	/** Registration is closed in this organization. */
	'not_found',
	'rate_limited',
] as const;
export type HeadlessErrorCode = (typeof HEADLESS_ERRORS)[number];
export const headlessError = z.strictObject({ error: z.enum(HEADLESS_ERRORS) });
export type HeadlessError = z.infer<typeof headlessError>;
