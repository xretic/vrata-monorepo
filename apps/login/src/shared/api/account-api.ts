// SPDX-License-Identifier: Apache-2.0
// Account actions reached from e-mail links. The browser calls route handlers of this app; they
// pass the request to the idp's internal listener (F1.5).
import {
	emailVerified,
	passwordChanged,
	registerAccepted,
	type EmailVerified,
	type PasswordChanged,
	type RegisterAccepted,
} from '@vrata/contracts/interaction';
import { postJson } from './post-json';
import type { ApiResult } from './result';

export interface AccountApi {
	requestPasswordReset(email: string): Promise<ApiResult<RegisterAccepted>>;
	completePasswordReset(token: string, password: string): Promise<ApiResult<PasswordChanged>>;
	verifyEmail(token: string, password: string): Promise<ApiResult<EmailVerified>>;
}

export function httpAccountApi(realm: string): AccountApi {
	const base = `/realms/${encodeURIComponent(realm)}/account/api` as const;
	return {
		requestPasswordReset: (email) =>
			postJson(`${base}/password-reset/request`, { email }, registerAccepted),
		completePasswordReset: (token, password) =>
			postJson(`${base}/password-reset/complete`, { token, password }, passwordChanged),
		verifyEmail: (token, password) =>
			postJson(`${base}/verify-email`, { token, password }, emailVerified),
	};
}
