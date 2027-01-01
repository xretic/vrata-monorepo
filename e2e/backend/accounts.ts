// SPDX-License-Identifier: Apache-2.0
// Registration, verification and reset: the same for the login pages and for the backends of sites.
import type { HeadlessErrorCode } from '@vrata/contracts/headless';
import {
	passwordResetComplete,
	passwordResetRequest,
	registerRequest,
	verifyEmailRequest,
	type InteractionErrorCode,
	type WorkChallenge,
} from '@vrata/contracts/interaction';
import { findPerson, register, sendLink, takeLink } from './directory.ts';
import type { Realm } from './settings.ts';

export type Step = { redirectTo: string } | { result: string } | { secret: string; uri: string };
export interface Refusal {
	readonly status: number;
	readonly error: InteractionErrorCode | HeadlessErrorCode;
	readonly reason?: string;
	/** Only with `challenge_required`. */
	readonly challenge?: WorkChallenge;
}
export const refuse = (status: number, error: Refusal['error']): Refusal => ({ status, error });

function weakness(candidate: string): string | undefined {
	if (candidate.length < 15) return 'too_short';
	return candidate.startsWith('password') ? 'blocklisted' : undefined;
}

/** `viaSite`: the links of the mail lead to the pages of the demo app (SEC-API-06). */
export function accountAction(
	realm: Realm,
	action: string,
	body: unknown,
	viaSite = false,
): Step | Refusal {
	switch (action) {
		case 'register': {
			const input = registerRequest.safeParse(body);
			if (!input.success) return refuse(400, 'invalid_request');
			if (realm === 'system') return refuse(404, 'not_found');
			const { email, password } = input.data;
			const weak = weakness(password);
			if (weak !== undefined) return { ...refuse(400, 'weak_password'), reason: weak };
			if (findPerson(realm, email) === undefined) {
				sendLink(register(realm, email, password), 'verify-email', viaSite);
			}
			return { result: 'check_inbox' };
		}
		case 'verify-email': {
			const { token, password } = verifyEmailRequest.parse(body);
			const one = takeLink(realm, 'verify-email', token, false);
			if (one === undefined) return refuse(400, 'invalid_token');
			if (one.password !== password) return refuse(401, 'invalid_credentials');
			takeLink(realm, 'verify-email', token, true);
			one.verified = true;
			return { result: 'email_verified' };
		}
		case 'password-reset/request': {
			const one = findPerson(realm, passwordResetRequest.parse(body).email);
			if (one !== undefined) sendLink(one, 'reset-password', viaSite);
			return { result: 'check_inbox' };
		}
		case 'password-reset/complete': {
			const input = passwordResetComplete.parse(body);
			const weak = weakness(input.password);
			const one = takeLink(realm, 'reset-password', input.token, weak === undefined);
			if (one === undefined) return refuse(400, 'invalid_token');
			if (weak !== undefined) return { ...refuse(400, 'weak_password'), reason: weak };
			one.password = input.password;
			// The link proved the mailbox.
			one.verified = true;
			return { result: 'password_changed' };
		}
		default:
			return refuse(404, 'not_found');
	}
}
