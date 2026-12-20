// SPDX-License-Identifier: Apache-2.0
// The console as a confidential client of the `system` realm (ADR-0009). `openid-client` does the
// protocol: PKCE, state, nonce, `iss`, and the checks of the ID token.
import 'server-only';

import type { ConsoleConfig } from '@vrata/config/console';
import * as oidc from 'openid-client';
import type { Session } from './session-store';

/** The admin-api as a resource (RFC 8707): the access token is for it and nothing else. */
const ADMIN_API = 'urn:vrata:admin-api';
// The idp gives a refresh token only for `offline_access`, and that only with `prompt=consent`
// (OpenID Connect Core, section 11).
const SCOPE = 'openid offline_access admin';
/** Administrators sign in with a second factor (SEC-AUTH-08). */
const ACR = 'vrata:loa:2';
const TIMEOUT_SECONDS = 5;

export interface SignIn {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
}

export type RefreshResult =
  | { readonly ok: true; readonly session: Session }
  /**
   * `not-sent`: the idp never saw the refresh token, which is still good. `failed`: it refused
   * the token, or may have used it up before the answer was lost; sending it again would look
   * like a stolen token (SEC-PROT-05).
   */
  | { readonly ok: false; readonly reason: 'failed' | 'not-sent' };

export interface OidcClient {
  start(): Promise<{ readonly url: URL; readonly signIn: SignIn }>;
  /** `search` is the query of the callback request. Throws if anything does not match. */
  finish(search: string, signIn: SignIn): Promise<Session>;
  refresh(session: Session): Promise<RefreshResult>;
  revoke(session: Session): Promise<void>;
  /** The idp's own sign-out; the browser goes there next. */
  endSessionUrl(): Promise<URL>;
  newSessionId(): string;
}

export function createOidcClient(config: ConsoleConfig): OidcClient {
  const redirectUri = `${config.publicConsoleUrl}/auth/callback`;
  let discovered: Promise<oidc.Configuration> | undefined;

  function discover(): Promise<oidc.Configuration> {
    const found = (discovered ??= oidc.discovery(
      new URL(config.issuer),
      config.clientId,
      undefined,
      oidc.ClientSecretBasic(config.clientSecret.reveal()),
      // Always over https, in development too: `openid-client` refuses anything else.
      { timeout: TIMEOUT_SECONDS },
    ));
    // A failed discovery is not kept: the idp may have been starting.
    found.catch(() => {
      if (discovered === found) discovered = undefined;
    });
    return found;
  }

  const nowSeconds = () => Math.floor(Date.now() / 1_000);

  return {
    start: async () => {
      const provider = await discover();
      const signIn = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        codeVerifier: oidc.randomPKCECodeVerifier(),
      };
      const url = oidc.buildAuthorizationUrl(provider, {
        redirect_uri: redirectUri,
        scope: SCOPE,
        resource: ADMIN_API,
        acr_values: ACR,
        prompt: 'consent',
        state: signIn.state,
        nonce: signIn.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(signIn.codeVerifier),
        code_challenge_method: 'S256',
      });
      return { url, signIn };
    },

    finish: async (search, signIn) => {
      const provider = await discover();
      const tokens = await oidc.authorizationCodeGrant(
        provider,
        // Our own address from the configuration, never from request headers (ADR-0010).
        new URL(`${redirectUri}${search}`),
        {
          expectedState: signIn.state,
          expectedNonce: signIn.nonce,
          pkceCodeVerifier: signIn.codeVerifier,
          idTokenExpected: true,
        },
        { resource: ADMIN_API },
      );
      const claims = tokens.claims();
      if (claims === undefined) throw new Error('the idp sent no ID token');
      // `acr_values` is only a wish (OpenID Connect Core, section 3.1.2.1), so check the answer.
      if (claims['acr'] !== ACR) throw new Error('signed in without a second factor');
      return {
        subject: claims.sub,
        accessToken: tokens.access_token,
        accessTokenExpiresAt: nowSeconds() + (tokens.expiresIn() ?? 0),
        refreshToken: tokens.refresh_token,
        createdAt: nowSeconds(),
      };
    },

    refresh: async (session) => {
      if (session.refreshToken === undefined) return { ok: false, reason: 'failed' };
      let provider: oidc.Configuration;
      try {
        provider = await discover();
      } catch {
        return { ok: false, reason: 'not-sent' };
      }
      try {
        const tokens = await oidc.refreshTokenGrant(provider, session.refreshToken, {
          resource: ADMIN_API,
        });
        const subject = tokens.claims()?.sub;
        if (subject !== undefined && subject !== session.subject) {
          return { ok: false, reason: 'failed' };
        }
        return {
          ok: true,
          session: {
            ...session,
            accessToken: tokens.access_token,
            accessTokenExpiresAt: nowSeconds() + (tokens.expiresIn() ?? 0),
            refreshToken: tokens.refresh_token ?? session.refreshToken,
          },
        };
      } catch (error) {
        return { ok: false, reason: neverConnected(error) ? 'not-sent' : 'failed' };
      }
    },

    revoke: async (session) => {
      if (session.refreshToken === undefined) return;
      await oidc.tokenRevocation(await discover(), session.refreshToken, {
        token_type_hint: 'refresh_token',
      });
    },

    // With `client_id`, which the library adds, and without `id_token_hint`: the browser gets
    // this address, and no token may reach it (SEC-SESS-04).
    endSessionUrl: async () =>
      oidc.buildEndSessionUrl(await discover(), {
        post_logout_redirect_uri: `${config.publicConsoleUrl}/`,
      }),

    // 32 random bytes, like the OAuth state.
    newSessionId: () => oidc.randomState(),
  };
}

const NO_CONNECTION = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'];

/** `fetch` reports why it failed on `cause`; these codes mean that nothing was sent. */
function neverConnected(error: unknown): boolean {
  const cause: unknown = error instanceof TypeError ? error.cause : undefined;
  const code: unknown = cause instanceof Error && 'code' in cause ? cause.code : undefined;
  return typeof code === 'string' && NO_CONNECTION.includes(code);
}
