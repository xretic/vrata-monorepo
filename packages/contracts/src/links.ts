// SPDX-License-Identifier: Apache-2.0
// Links to account pages of the login app that carry a one-time token (SEC-AUTH-06). Shared by
// whoever issues them (worker e-mails, `vrata admin bootstrap`) and the login app that reads
// them (docs/architecture/routing-and-origins.md). The token travels in the fragment, which
// browsers never send to a server, so it does not reach access logs, proxies or Referer; the
// page posts it to the idp in a request body.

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
