// SPDX-License-Identifier: Apache-2.0
// Stand-ins for the idp in the development preview. Try: password "wrong", code 000000 (wrong),
// 111111 (locked), a new password that starts with "password" (refused as common).
import type { AccountApi } from '../../shared/api/account-api';
import type { InteractionApi } from '../../shared/api/interaction-api';
import type { LogoutApi } from '../../shared/api/logout-api';
import type { ApiResult } from '../../shared/api/result';

const ok = <T>(value: T): Promise<ApiResult<T>> =>
	new Promise((resolve) => {
		setTimeout(() => {
			resolve({ ok: true, value });
		}, 300);
	});
const fail = (error: 'invalid_credentials' | 'rate_limited') =>
	Promise.resolve({ ok: false, error } as const);
const blocklisted = { ok: false, error: 'weak_password', reason: 'blocklisted' } as const;

export const demoInteractionApi: InteractionApi = {
	signIn: ({ password }) =>
		password === 'wrong' ? fail('invalid_credentials') : ok({ redirectTo: '/dev/code' }),
	register: ({ password }) =>
		password.startsWith('password')
			? Promise.resolve(blocklisted)
			: ok({ result: 'check_inbox' as const }),
	confirmCode: (code) => {
		if (code === '000000') return fail('invalid_credentials');
		if (code === '111111') return fail('rate_limited');
		return ok({ redirectTo: '/dev/consent' });
	},
	startAuthenticator: () =>
		ok({
			secret: 'SAMPLEKEYNOTREALSAMPLEKEYNOTREAL',
			uri: 'otpauth://totp/Vrata:alice?secret=SAMPLEKEYNOTREALSAMPLEKEYNOTREAL&issuer=Vrata',
		}),
	consent: () => ok({ redirectTo: '/dev/sign-in' }),
	abort: () => ok({ redirectTo: '/dev/sign-in' }),
};

export const demoAccountApi: AccountApi = {
	requestPasswordReset: () => ok({ result: 'check_inbox' as const }),
	completePasswordReset: (_token, password) =>
		password.startsWith('password')
			? Promise.resolve(blocklisted)
			: ok({ result: 'password_changed' as const }),
	verifyEmail: (_token, password) =>
		password === 'wrong'
			? fail('invalid_credentials')
			: ok({ result: 'email_verified' as const }),
};

export const demoLogoutApi: LogoutApi = {
	finish: () => ok({ redirectTo: '/dev/sign-in' }),
};
