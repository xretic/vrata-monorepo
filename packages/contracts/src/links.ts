// SPDX-License-Identifier: Apache-2.0
// Links to account pages of the login app that carry a one-time token (SEC-AUTH-06). Shared by
// whoever issues them (worker e-mails, `vrata admin bootstrap`) and the login app that reads
// them (docs/architecture/routing-and-origins.md). The token travels in the fragment, which
// browsers never send to a server, so it does not reach access logs, proxies or Referer; the
// page posts it to the idp in a request body.

import { z } from 'zod';
import { redirectUri } from './uri.js';

export type AccountLinkPage = 'reset-password' | 'verify-email';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** `realmUrl` is `${VRATA_PUBLIC_AUTH_URL}/realms/{realm}`, for example the admin issuer. */
export function accountLink(realmUrl: string, page: AccountLinkPage, token: string): string {
	if (!TOKEN.test(token)) throw new TypeError('token must be 32 random bytes in base64url');
	const base = new URL(realmUrl);
	if (base.search !== '' || base.hash !== '' || !/^\/realms\/[a-z0-9-]+$/.test(base.pathname)) {
		throw new TypeError('realmUrl must be <origin>/realms/<realm>');
	}
	return `${base.origin}${base.pathname}/account/${page}#token=${token}`;
}

/**
 * SEC-API-06: a link to the page of a site, exactly as an administrator registered it. The token is in
 * the fragment here too: the page posts it to the site's backend, which sends it to the headless API.
 */
export function siteLink(registered: string, token: string): string {
	if (!TOKEN.test(token)) throw new TypeError('token must be 32 random bytes in base64url');
	const page = redirectUri.parse(registered);
	return `${page}#token=${token}`;
}

/** The session-bound secret oidc-provider makes for one sign-out: 24 bytes in hex or a nanoid. */
const LOGOUT_SECRET = /^[A-Za-z0-9_-]{21,128}$/;

export interface LogoutPageParameters {
	readonly xsrf: string;
	/** False when nobody is signed in or another user is signing in: finish without asking. */
	readonly confirm: boolean;
}

/**
 * Path of the login app's sign-out page (F1.8), where the idp sends the browser from
 * `/protocol/openid-connect/logout`. The page posts `xsrf` and, to sign out, `logout=yes` as a
 * form body with `fetch` to `…/logout/confirm` and goes to the answer's `redirectTo`
 * (`logoutRedirect`). The secret travels in the fragment, like the tokens above.
 */
export function logoutPagePath(realm: string, parameters: LogoutPageParameters): string {
	if (!/^[a-z0-9-]+$/.test(realm)) throw new TypeError('realm must be a slug');
	if (!LOGOUT_SECRET.test(parameters.xsrf)) throw new TypeError('xsrf is not a sign-out secret');
	const confirm = parameters.confirm ? 'yes' : 'no';
	return `/realms/${realm}/account/logout#xsrf=${parameters.xsrf}&confirm=${confirm}`;
}

/** Reads `location.hash` of the sign-out page; undefined when it was not opened by the idp. */
export function parseLogoutFragment(hash: string): LogoutPageParameters | undefined {
	const parameters = new URLSearchParams(hash.replace(/^#/, ''));
	const xsrf = parameters.get('xsrf') ?? '';
	// Anything but an explicit "no" asks the user.
	return LOGOUT_SECRET.test(xsrf)
		? { xsrf, confirm: parameters.get('confirm') !== 'no' }
		: undefined;
}

/** Answer of `POST …/logout/confirm`: where the browser goes next (`location.assign`). */
export const logoutRedirect = z.strictObject({
	// The page navigates to it: never `javascript:` or another scheme.
	redirectTo: z.url({ protocol: /^https?$/ }).max(8_192),
});
export type LogoutRedirect = z.infer<typeof logoutRedirect>;
