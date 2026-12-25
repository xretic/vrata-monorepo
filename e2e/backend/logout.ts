// SPDX-License-Identifier: Apache-2.0
// The same detour as apps/idp/src/oidc/logout.ts: the login app asks, and gets its answer as JSON.
import { logoutPagePath } from '@vrata/contracts/links';
import type { KoaContextWithOIDC } from 'oidc-provider';
import { ORIGINS, type Realm } from './settings.ts';

const LOGOUT = '/protocol/openid-connect/logout';

export function fetchLogout(realm: Realm) {
	return async (ctx: KoaContextWithOIDC, next: () => Promise<unknown>): Promise<void> => {
		const confirming = ctx.method === 'POST' && ctx.path === `${LOGOUT}/confirm`;
		if (confirming && ctx.get('origin') !== ORIGINS.auth) {
			ctx.status = 403;
			ctx.body = { error: 'forbidden' };
			return;
		}
		await next();
		if (confirming && ctx.status === 303) {
			const redirectTo = ctx.response.get('location');
			ctx.remove('location');
			ctx.status = 200;
			ctx.body = { redirectTo };
		} else if (ctx.path === LOGOUT && ctx.status === 200) {
			const { session } = ctx.oidc;
			const confirm = session?.accountId !== undefined;
			ctx.status = 303;
			ctx.redirect(
				logoutPagePath(realm, { xsrf: String(session?.state?.['secret']), confirm }),
			);
		}
	};
}
