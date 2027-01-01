// SPDX-License-Identifier: Apache-2.0
// SEC-API-03: a finished headless sign-in ends in an authorization code of oidc-provider, made of
// its own models. The token endpoint does the rest as for every other code: it authenticates the
// client again, checks PKCE, lets the code work once, and issues the tokens.

import type { HeadlessSite } from './client.guard.js';

export interface SignedIn {
	readonly accountId: string;
	/** From before the password was checked (SEC-AUTH-07). */
	readonly signedInAt: number;
	readonly amr: readonly string[];
	readonly acr: string;
	readonly scope: string;
	readonly codeChallenge: string;
}

export async function issueAuthorizationCode(
	{ realm: { provider }, client }: HeadlessSite,
	signedIn: SignedIn,
): Promise<string> {
	const { accountId, scope } = signedIn;
	// No consent screen: the user typed the password into the site itself, and an administrator
	// allowed the site to work this way.
	const grant = new provider.Grant({ clientId: client.clientId, accountId });
	grant.addOIDCScope(scope);
	const code = new provider.AuthorizationCode({
		client,
		accountId,
		scope,
		grantId: await grant.save(),
		// Asked for by the types only; oidc-provider does not store it.
		gty: 'authorization_code',
		acr: signedIn.acr,
		amr: [...signedIn.amr],
		authTime: signedIn.signedInAt,
		codeChallenge: signedIn.codeChallenge,
		codeChallengeMethod: 'S256',
	});
	return code.save();
}
