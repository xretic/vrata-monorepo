// SPDX-License-Identifier: Apache-2.0
// Sign-out (docs/architecture/routing-and-origins.md, F1.8). oidc-provider takes a form body; the
// idp answers it with JSON, because our CSP lets no form end in a redirect to another origin.
import { logoutRedirect, type LogoutRedirect } from '@vrata/contracts/links';
import type { ApiResult } from './result';

const TIMEOUT_MS = 15_000;

export interface LogoutApi {
	/** `xsrf` is the secret from the fragment. With `signOut` false the session stays. */
	finish(xsrf: string, signOut: boolean): Promise<ApiResult<LogoutRedirect>>;
}

export function httpLogoutApi(realm: string): LogoutApi {
	const path =
		`/realms/${encodeURIComponent(realm)}/protocol/openid-connect/logout/confirm` as const;
	return {
		finish: async (xsrf, signOut) => {
			try {
				const response = await fetch(path, {
					method: 'POST',
					headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
					body: new URLSearchParams({
						xsrf,
						...(signOut ? { logout: 'yes' } : {}),
					}).toString(),
					credentials: 'same-origin',
					cache: 'no-store',
					redirect: 'error',
					signal: AbortSignal.timeout(TIMEOUT_MS),
				});
				// The secret belongs to one sign-out of one session: used, or of another one.
				if (response.status === 400) return { ok: false, error: 'interaction_expired' };
				if (!response.ok) return { ok: false, error: 'unavailable' };
				return { ok: true, value: logoutRedirect.parse(await response.json()) };
			} catch {
				return { ok: false, error: 'unavailable' };
			}
		},
	};
}
