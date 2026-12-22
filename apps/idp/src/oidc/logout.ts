// SPDX-License-Identifier: Apache-2.0
// Sign-out without HTML forms (docs/architecture/flows.md §7). oidc-provider asks for confirmation
// with a form, or submits one by script when there is nothing to ask. Neither works under our CSP:
// it runs no script, and Chrome applies `form-action 'self'` to the redirect after a form, which
// ends at the relying party. So the browser goes to the login app's page, which confirms with
// `fetch`, and the answer to that is JSON. oidc-provider still does all of the protocol: checks of
// the hint and the redirect URI, the xsrf secret, revoking grants, ending the session.

import { logoutPagePath } from '@vrata/contracts/links';
import type { KoaContextWithOIDC } from 'oidc-provider';
import { realmIssuer, ROUTES, type ProviderEvents } from './configuration.js';

type Next = () => Promise<unknown>;

const CONFIRM_PATH = `${ROUTES.end_session}/confirm`;

/**
 * True when oidc-provider answered with one of its sign-out forms: at the logout endpoint, or when
 * an authorization is resumed by someone other than the signed-in user, who is signed out first.
 */
function askedToSignOut(ctx: KoaContextWithOIDC, issuer: string): boolean {
  if (ctx.status !== 200) return false;
  if (ctx.oidc.route === 'end_session') return true;
  // A successful `form_post` response is a 200 from the same route, but it has a result. After
  // the sign-out the browser comes back here (`ctx.path` is relative to the issuer, see mount.ts).
  return (
    ctx.oidc.route === 'resume' &&
    ctx.oidc.result === undefined &&
    ctx.oidc.session?.state?.['postLogoutRedirectUri'] === `${issuer}${ctx.path}`
  );
}

/** SEC-DATA-05. The session is gone from storage by now, but still in the request's context. */
async function recordSignOut(ctx: KoaContextWithOIDC, events: ProviderEvents): Promise<void> {
  const { session, client, params } = ctx.oidc;
  // "Stay signed in" comes here too, without `logout`.
  if (params?.['logout'] === undefined || session?.accountId === undefined) return;
  const userAgent = ctx.get('user-agent');
  try {
    await events.signedOut({
      accountId: session.accountId,
      clientId: client?.clientId,
      ip: ctx.ip,
      userAgent: userAgent === '' ? undefined : userAgent,
    });
  } catch (error) {
    events.failed(error);
  }
}

/** Koa middleware around oidc-provider's routes (`provider.use`). */
export function fetchLogout(realm: string, publicAuthUrl: string, events?: ProviderEvents) {
  const issuer = realmIssuer(publicAuthUrl, realm);
  return async (ctx: KoaContextWithOIDC, next: Next): Promise<void> => {
    const confirming = ctx.method === 'POST' && ctx.path === CONFIRM_PATH;
    // SEC-SESS-03, on top of the xsrf secret.
    if (confirming && ctx.get('origin') !== publicAuthUrl) {
      ctx.status = 403;
      ctx.body = { error: 'forbidden' };
      return;
    }
    await next();
    if (confirming) {
      const redirectTo = ctx.response.get('location');
      if (ctx.status !== 303 || redirectTo === '') return;
      if (events !== undefined) await recordSignOut(ctx, events);
      ctx.remove('location');
      ctx.status = 200;
      ctx.body = { redirectTo };
      return;
    }
    // Absent for a path that no route matched.
    const oidc = ctx.oidc as KoaContextWithOIDC['oidc'] | undefined;
    if (oidc === undefined || !askedToSignOut(ctx, issuer)) return;
    const xsrf = oidc.session?.state?.['secret'];
    if (typeof xsrf !== 'string') throw new Error('sign-out without an xsrf secret');
    ctx.status = 303;
    ctx.redirect(
      logoutPagePath(realm, {
        xsrf,
        confirm: oidc.route === 'end_session' && oidc.session?.accountId !== undefined,
      }),
    );
  };
}
