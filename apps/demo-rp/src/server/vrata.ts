// SPDX-License-Identifier: Apache-2.0
// Everything this application needs from Vrata, with `openid-client`. See README.md.
import 'server-only';

import * as oidc from 'openid-client';
import { getConfig } from './config';
import type { PendingSignIn, SignedIn } from './session';

let discovered: Promise<oidc.Configuration> | undefined;

/** Reads the addresses and keys from `{issuer}/.well-known/openid-configuration`. */
function vrata(): Promise<oidc.Configuration> {
	const { issuer, clientId, clientSecret } = getConfig();
	discovered ??= oidc
		.discovery(
			new URL(issuer),
			clientId,
			undefined,
			oidc.ClientSecretBasic(clientSecret.reveal()),
			// Also check the signature of ID tokens, not only the connection they came over.
			{ timeout: 5, execute: [oidc.enableNonRepudiationChecks] },
		)
		.catch((error: unknown) => {
			discovered = undefined;
			throw error;
		});
	return discovered;
}

/** Registered at Vrata character by character: one exact address, no wildcards. */
const redirectUri = () => `${getConfig().publicDemoUrl}/auth/callback`;

/** Step 1: remember `state`, `nonce` and the PKCE verifier, and send the browser to Vrata. */
export async function startSignIn(): Promise<{ url: URL; pending: PendingSignIn }> {
	const pending = {
		state: oidc.randomState(),
		nonce: oidc.randomNonce(),
		codeVerifier: oidc.randomPKCECodeVerifier(),
	};
	const url = oidc.buildAuthorizationUrl(await vrata(), {
		redirect_uri: redirectUri(),
		scope: 'openid profile email offline_access',
		// `offline_access` asks for a refresh token; the specification requires consent for it.
		prompt: 'consent',
		state: pending.state,
		nonce: pending.nonce,
		code_challenge: await oidc.calculatePKCECodeChallenge(pending.codeVerifier),
		code_challenge_method: 'S256',
	});
	return { url, pending };
}

/** Step 2: exchange the code for tokens. Throws unless state, nonce, issuer and keys all match. */
export async function finishSignIn(search: string, pending: PendingSignIn): Promise<SignedIn> {
	const tokens = await oidc.authorizationCodeGrant(
		await vrata(),
		new URL(`${redirectUri()}${search}`),
		{
			expectedState: pending.state,
			expectedNonce: pending.nonce,
			pkceCodeVerifier: pending.codeVerifier,
			idTokenExpected: true,
		},
	);
	return signedInWith(tokens, 'redirect');
}

/**
 * The same for a code from the headless API (headless.ts): nothing was redirected, so there is no
 * `state` and no `redirect_uri`. The library checks `iss`, `aud`, lifetime and signature of the ID token.
 */
export async function redeemCode(code: string, codeVerifier: string): Promise<SignedIn> {
	const tokens = await oidc.genericGrantRequest(await vrata(), 'authorization_code', {
		code,
		code_verifier: codeVerifier,
	});
	return signedInWith(tokens, 'form');
}

function signedInWith(
	tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers,
	via: SignedIn['via'],
): SignedIn {
	const claims = tokens.claims();
	if (claims === undefined) throw new Error('no ID token');
	return {
		accessToken: tokens.access_token,
		refreshToken: tokens.refresh_token,
		claims,
		subject: claims.sub,
		refreshes: 0,
		via,
	};
}

/** Claims about the person, fresh from Vrata; `undefined` once the access token has expired. */
export async function userInfo({ accessToken, subject }: SignedIn) {
	try {
		return await oidc.fetchUserInfo(await vrata(), accessToken, subject);
	} catch {
		return undefined;
	}
}

/** New tokens without the browser. Each refresh token works once: always keep the new one. */
export async function refresh(session: SignedIn): Promise<SignedIn> {
	if (session.refreshToken === undefined) throw new Error('no refresh token');
	const tokens = await oidc.refreshTokenGrant(await vrata(), session.refreshToken);
	return {
		...session,
		accessToken: tokens.access_token,
		refreshToken: tokens.refresh_token ?? session.refreshToken,
		claims: tokens.claims() ?? session.claims,
		refreshes: session.refreshes + 1,
	};
}

/** Signing out after a sign-in with our own form: Vrata has no browser session, only these tokens. */
export async function revoke({ refreshToken, accessToken }: SignedIn): Promise<void> {
	await oidc.tokenRevocation(await vrata(), refreshToken ?? accessToken);
}

/**
 * Signing out here is not enough: the person is still signed in at Vrata. The library adds our
 * `client_id`. Leave out `id_token_hint`: this address goes to the browser, and tokens do not.
 */
export async function signOutUrl(): Promise<URL> {
	return oidc.buildEndSessionUrl(await vrata(), {
		post_logout_redirect_uri: `${getConfig().publicDemoUrl}/`,
	});
}
