// SPDX-License-Identifier: Apache-2.0
// Loads one realm's provider: realm by slug, signing keys (generated on first use, B1.8),
// storage adapter (B1.6), clients and accounts of that realm only (B1.9). Dependencies are
// injected so the wiring stays testable.

import { realmSettings } from '@vrata/contracts/realm-settings';
import { CONSOLE_CLIENT_ID } from '@vrata/db';
import type { AdapterFactory, AdapterPayload } from 'oidc-provider';
import { refuseNul } from './adapter.js';
import { accountFinder, clientAdapter, siteClients, type AccountView } from './accounts.js';
import { realmIssuer, realmSession, type SignedOut, type TokenReuse } from './configuration.js';
import { createRealmProvider, type RealmProvider } from './registry.js';

type Jwk = Readonly<Record<string, string>>;

export interface RealmLoaderDeps {
	readonly publicAuthUrl: string;
	readonly cookieKeys: readonly string[];
	/** VRATA_CONSOLE_REGISTRATION: who may create an account for the console. */
	readonly consoleRegistration: 'invited' | 'open';
	findRealm(slug: string): Promise<
		| {
				readonly id: string;
				readonly slug: string;
				readonly settings: unknown;
		  }
		| undefined
	>;
	ensureKeys(realmId: string): Promise<unknown>;
	loadKeys(realmId: string): Promise<{ readonly privateJwks: readonly Jwk[] }>;
	/** Storage for every model except `Client`. */
	adapterFor(realmId: string): AdapterFactory;
	findClient(realmId: string, clientId: string): Promise<AdapterPayload | undefined>;
	findAccount(realmId: string, sub: string): Promise<AccountView | undefined>;
	/** Names of the roles of a user, from the strongest (ADR-0026). */
	findRoles(realmId: string, sub: string): Promise<readonly string[]>;
	/** Whether the user has a confirmed second factor (B1.16). */
	hasTotp(realmId: string, userId: string): Promise<boolean>;
	/** Audit of a sign-out (SEC-DATA-05). */
	auditSignOut(realmId: string, event: SignedOut): Promise<void>;
	/** Audit of a reused refresh token or authorization code (SEC-PROT-04/05). */
	auditTokenReuse(realmId: string, event: TokenReuse): Promise<void>;
	/** Logs an internal error of the provider or an event handler; never throws. */
	reportError(error: unknown): void;
}

export function createRealmLoader(
	deps: RealmLoaderDeps,
): (slug: string) => Promise<RealmProvider | undefined> {
	return async (slug) => {
		const realm = await deps.findRealm(slug);
		if (realm === undefined) return undefined;
		await deps.ensureKeys(realm.id);
		const { privateJwks } = await deps.loadKeys(realm.id);
		const storage = deps.adapterFor(realm.id);
		// Invalid stored settings stop the realm from loading rather than opening it by default.
		const stored = realmSettings.parse(realm.settings);
		const session = realmSession(realm.slug, stored.session);
		// SEC-API-02: the one place that decides which realm has sign-in pages and which has the API.
		const signInPages = realm.slug === 'system';
		// The installation decides about the console, not what is stored for its realm.
		const settings = signInPages ? { ...stored, registration: { enabled: true } } : stored;
		const find = (clientId: string) => deps.findClient(realm.id, clientId);
		// What is stored for another client of the administrators' realm does not count: only the console may
		// send people to our pages and get tokens for admin-api.
		const findConsole = (clientId: string) =>
			clientId === CONSOLE_CLIENT_ID ? find(clientId) : Promise.resolve(undefined);
		const clients = clientAdapter(
			signInPages
				? findConsole
				: siteClients(realmIssuer(deps.publicAuthUrl, realm.slug), find),
		);
		return createRealmProvider(
			{
				realm: realm.slug,
				signInPages,
				publicAuthUrl: deps.publicAuthUrl,
				cookieKeys: deps.cookieKeys,
				jwks: privateJwks,
				adapter: (model) => refuseNul(model === 'Client' ? clients : storage(model)),
				events: {
					signedOut: (event) => deps.auditSignOut(realm.id, event),
					tokenReuse: (event) => deps.auditTokenReuse(realm.id, event),
					failed: (error) => {
						deps.reportError(error);
					},
				},
				...(session === undefined ? {} : { session }),
				findAccount: accountFinder(
					(sub) => deps.findAccount(realm.id, sub),
					signInPages
						? undefined
						: {
								pictures: `${realmIssuer(deps.publicAuthUrl, realm.slug)}/avatars`,
								findRoles: (sub) => deps.findRoles(realm.id, sub),
							},
				),
				mfa: {
					// SEC-AUTH-11: the system realm always requires a second factor.
					required: realm.slug === 'system' || settings.mfa.required,
					hasFactor: (accountId) => deps.hasTotp(realm.id, accountId),
				},
			},
			realm.id,
			settings,
			signInPages && deps.consoleRegistration !== 'open',
		);
	};
}
