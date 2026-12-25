// SPDX-License-Identifier: Apache-2.0
// Interaction API (B1.11): JSON between the login pages and the idp, under
// /realms/{realm}/interaction/{uid}/api/*. Errors are one of a fixed set of codes (SEC-AUTH-03).

import { z } from 'zod';
import { storable } from './text.js';

/** POST …/api/password. The password limit stops multi-megabyte bodies; policy is 128. */
export const passwordLoginRequest = z.strictObject({
	email: storable(z.string().trim().min(1).max(254)),
	password: z.string().min(1).max(4_096),
});
export type PasswordLoginRequest = z.infer<typeof passwordLoginRequest>;

/** POST …/api/consent and …/api/abort take an empty object. */
export const emptyRequest = z.strictObject({});

/** Successful steps answer with where the browser goes next (`location.assign`). */
export const interactionRedirect = z.strictObject({ redirectTo: z.string().max(2_048) });
export type InteractionRedirect = z.infer<typeof interactionRedirect>;

/**
 * Set by the login app's server on calls to the internal listener: the address of the browser, for
 * limits and the audit log. The public listener never reads it (SEC-NET-04).
 */
export const CLIENT_ADDRESS_HEADER = 'x-vrata-client-ip';
export const clientAddress = z.union([z.ipv4(), z.ipv6()]);

export const INTERACTION_ERRORS = [
	'invalid_request',
	'weak_password',
	'invalid_token',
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
const name = z.string().max(64);
export const interactionDetails = z.strictObject({
	uid: name,
	prompt: z.strictObject({
		name,
		reasons: z.array(name).max(16),
		missingScopes: z.array(z.string().max(255)).max(64),
		missingClaims: z.array(z.string().max(255)).max(64),
	}),
	client: z.strictObject({
		clientId: z.string().max(255),
		clientName: z.string().max(255).optional(),
	}),
	params: z.strictObject({
		scope: z.string().max(2_048).optional(),
		loginHint: z.string().max(254).optional(),
	}),
});

/**
 * POST …/api/register. Unlike sign-in, the e-mail must be a valid address, since mail will be
 * sent to it; the password policy is checked server-side.
 */
export const registerRequest = z.strictObject({
	email: z.string().trim().max(254).pipe(z.email()),
	password: z.string().min(1).max(4_096),
});
export type RegisterRequest = z.infer<typeof registerRequest>;

/**
 * The only success answer to a registration, whether the e-mail was new or taken
 * (SEC-AUTH-03): the mailbox owner learns which in the mail.
 */
export const registerAccepted = z.strictObject({ result: z.literal('check_inbox') });
export type RegisterAccepted = z.infer<typeof registerAccepted>;

/** Why a new password was refused; telling the user is safe (it says nothing about accounts). */
export const WEAK_PASSWORD_REASONS = [
	'too_short',
	'too_long',
	'blocklisted',
	'same_as_previous',
] as const;
export const weakPassword = z.strictObject({
	error: z.literal('weak_password'),
	reason: z.enum(WEAK_PASSWORD_REASONS),
});
export type WeakPassword = z.infer<typeof weakPassword>;

/**
 * POST /realms/{realm}/account/verify-email (internal listener, called by the login app). With the
 * password chosen at registration: the link alone would let the owner of a mailbox confirm an
 * account that a stranger prepared (SEC-AUTH-12). A wrong one answers `invalid_credentials`.
 */
export const verifyEmailRequest = z.strictObject({
	token: z.string().min(1).max(64),
	password: z.string().min(1).max(4_096),
});
export const emailVerified = z.strictObject({ result: z.literal('email_verified') });
export type EmailVerified = z.infer<typeof emailVerified>;
export type InteractionDetails = z.infer<typeof interactionDetails>;

/**
 * POST /realms/{realm}/account/password-reset/request (internal listener, B1.15). Answered with
 * `registerAccepted` (`check_inbox`) whether or not the address has an account (SEC-AUTH-03).
 */
export const passwordResetRequest = z.strictObject({
	email: storable(z.string().trim().min(1).max(254)),
});

/** POST /realms/{realm}/account/password-reset/complete (internal listener, B1.15). */
export const passwordResetComplete = z.strictObject({
	token: z.string().min(1).max(64),
	password: z.string().min(1).max(4_096),
});
export const passwordChanged = z.strictObject({ result: z.literal('password_changed') });
export type PasswordChanged = z.infer<typeof passwordChanged>;

/**
 * POST …/api/totp (B1.16): a code from the authenticator app. Spaces are dropped, since apps show
 * codes as "123 456"; the server checks the format.
 */
export const totpRequest = z.strictObject({
	code: z
		.string()
		.max(16)
		.transform((code) => code.replace(/\s+/g, '')),
});

/** POST …/api/totp/enroll answer: the secret, shown once as a QR code (`uri`) and as text. */
export const totpEnrollment = z.strictObject({
	secret: z.string().max(64),
	uri: z.string().max(1_024),
});
export type TotpEnrollment = z.infer<typeof totpEnrollment>;
