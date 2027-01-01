// SPDX-License-Identifier: Apache-2.0
// Everything this application needs from Vrata, with `openid-client`. See README.md.
import 'server-only';

import * as oidc from 'openid-client';
import { getConfig } from './config';
import type { SignedIn } from './session';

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

/**
 * Exchanges the code from the sign-in API (headless.ts) for tokens. Nothing was redirected, so there is no
 * `state` and no `redirect_uri`. The library checks `iss`, `aud`, lifetime and signature of the ID token.
 */
export async function redeemCode(code: string, codeVerifier: string): Promise<SignedIn> {
	const tokens = await oidc.genericGrantRequest(await vrata(), 'authorization_code', {
		code,
		code_verifier: codeVerifier,
	});
	const claims = tokens.claims();
	if (claims === undefined) throw new Error('no ID token');
	return {
		accessToken: tokens.access_token,
		refreshToken: tokens.refresh_token,
		claims,
		subject: claims.sub,
		refreshes: 0,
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

/** New tokens. Each refresh token works once: always keep the new one. */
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

/** Signing out: Vrata has no session of the browser, only these tokens. */
export async function revoke({ refreshToken, accessToken }: SignedIn): Promise<void> {
	await oidc.tokenRevocation(await vrata(), refreshToken ?? accessToken);
}
