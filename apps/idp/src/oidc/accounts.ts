// SPDX-License-Identifier: Apache-2.0
// Clients and accounts as oidc-provider sees them (B1.9). Both are read-only views of the
// database: clients are created by admins (SEC-PROT-10), accounts by registration.

import { signInRevoked } from '@vrata/db';
import type { Account, Adapter, AdapterPayload, FindAccount } from 'oidc-provider';

export interface AccountView {
	readonly id: string;
	readonly email: string;
	readonly emailVerified: boolean;
	readonly displayName: string | null;
	/** Name of the picture in the storage (ADR-0025). */
	readonly avatar: string | null;
	/** Sign-ins up to this moment are void (password reset, sign-out everywhere, disabled). */
	readonly sessionsRevokedAt: Date | null;
}

type FindAccountArguments = Parameters<FindAccount>;

/**
 * When the user signed in, in seconds: of the code or refresh token being redeemed, otherwise of
 * the browser session. Undefined for opaque access tokens, which live minutes and need the grant.
 */
function signedInAt(
	ctx: FindAccountArguments[0],
	token: FindAccountArguments[2],
): number | undefined {
	if (token === undefined) return ctx.oidc.session?.loginTs;
	return 'authTime' in token && typeof token.authTime === 'number' ? token.authTime : undefined;
}

/**
 * `findAccount` for one realm. The provider filters the returned claims by the granted scopes
 * (`claims` in configuration.ts); unknown and disabled accounts look the same (undefined).
 *
 * So does an account whose sessions were revoked after this sign-in (SEC-AUTH-07): revocation
 * deletes the stored records, but a request in flight can write its session, grant or token back.
 */
export function accountFinder(
	lookup: (sub: string) => Promise<AccountView | undefined>,
	/** Only for an organization: the console shows pictures and roles of its people itself. */
	site?: {
		/** Where the pictures of this realm are. */
		readonly pictures: string;
		findRoles(sub: string): Promise<readonly string[]>;
	},
): FindAccount {
	return async (ctx, sub, token): Promise<Account | undefined> => {
		const account = await lookup(sub);
		if (account === undefined) return undefined;
		const since = signedInAt(ctx, token);
		if (since !== undefined && signInRevoked(account.sessionsRevokedAt, since))
			return undefined;
		return {
			accountId: account.id,
			claims: async (_use, scope) => ({
				sub: account.id,
				email: account.email,
				email_verified: account.emailVerified,
				...(account.displayName === null ? {} : { name: account.displayName }),
				...(account.avatar === null || site === undefined
					? {}
					: { picture: `${site.pictures}/${account.avatar}` }),
				// Read only for who asks: it takes two more queries.
				...(site !== undefined && scope.split(' ').includes('roles')
					? { roles: await site.findRoles(sub) }
					: {}),
			}),
		};
	};
}

const READ_ONLY = (): Promise<never> =>
	Promise.reject(new Error('clients are managed by admin-api'));

type FindClient = (clientId: string) => Promise<AdapterPayload | undefined>;

/**
 * SEC-API-02: what oidc-provider learns about the application of a site. Everything about the protocol is
 * decided here, so a stored document cannot turn on a grant, a redirect or a client without a secret.
 */
export function siteClients(issuer: string, find: FindClient): FindClient {
	return async (clientId) => {
		const stored = await find(clientId);
		if (typeof stored?.client_secret !== 'string') return undefined;
		return {
			client_id: stored.client_id,
			client_secret: stored.client_secret,
			client_name: stored.client_name,
			link_pages: stored['link_pages'],
			token_endpoint_auth_method: 'client_secret_basic',
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			// oidc-provider wants an address for this response type. Nothing ever redirects to it: the realm
			// has no authorization endpoint, and a code of the API is bound to its PKCE challenge instead.
			redirect_uris: [issuer],
		};
	};
}

/** The `Client` model adapter: lookups only, writes are refused. */
export function clientAdapter(find: FindClient): Adapter {
	return {
		find: (id) => find(id),
		findByUid: () => Promise.resolve(undefined),
		findByUserCode: () => Promise.resolve(undefined),
		upsert: READ_ONLY,
		consume: READ_ONLY,
		destroy: READ_ONLY,
		revokeByGrantId: READ_ONLY,
	};
}
