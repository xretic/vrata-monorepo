// SPDX-License-Identifier: Apache-2.0
// Test helpers for the OIDC layer: an in-memory adapter and a realm provider with two public
// clients and one account. Imported by tests only (excluded from coverage and from the build).

import { realmSettings } from '@vrata/contracts/realm-settings';
import { generateSigningKey, randomToken } from '@vrata/crypto';
import { AlreadyConsumedError } from '@vrata/db';
import type { Adapter, AdapterPayload } from 'oidc-provider';
import { accountFinder, clientAdapter, type AccountView } from './accounts.js';
import type { ProviderEvents } from './configuration.js';
import type { MfaPolicy } from './mfa.js';
import { createRealmProvider, type RealmProvider } from './registry.js';

export const PUBLIC_AUTH_URL = 'https://auth.example.test';
export const REDIRECT_URI = 'https://app.example.test/callback';

export const POST_LOGOUT_URI = 'https://app.example.test/bye';

export const ACCOUNT: AccountView = {
	id: '6f1c2b4e-0d6a-4f7e-9a51-3c2d1e0f4a5b',
	email: 'ada@example.test',
	emailVerified: true,
	displayName: 'Ada',
	sessionsRevokedAt: null,
};

export const publicClient = (clientId: string, firstParty: boolean): AdapterPayload => ({
	client_id: clientId,
	token_endpoint_auth_method: 'none',
	redirect_uris: [REDIRECT_URI],
	post_logout_redirect_uris: [POST_LOGOUT_URI],
	grant_types: ['authorization_code', 'refresh_token'],
	response_types: ['code'],
	first_party: firstParty,
});

export const API_SECRET = randomToken();

/** `demo` is a third-party client (consent required); `web` is first-party. */
const TEST_CLIENTS: Readonly<Record<string, AdapterPayload>> = {
	demo: publicClient('demo', false),
	web: publicClient('web', true),
	// Confidential: an API that introspects the tokens it is given.
	api: {
		...publicClient('api', false),
		token_endpoint_auth_method: 'client_secret_basic',
		client_secret: API_SECRET,
	},
};

export function memoryAdapter(): Adapter {
	const store = new Map<string, AdapterPayload>();
	return {
		find: (id) => Promise.resolve(store.get(id)),
		findByUid: (uid) =>
			Promise.resolve([...store.values()].find((payload) => payload.uid === uid)),
		findByUserCode: () => Promise.resolve(undefined),
		upsert: (id, payload) => {
			store.set(id, payload);
			return Promise.resolve();
		},
		consume: (id) => {
			const payload = store.get(id);
			// As the real store: only one of two parallel requests wins.
			if (payload?.consumed !== undefined)
				return Promise.reject(new AlreadyConsumedError('test'));
			if (payload !== undefined) store.set(id, { ...payload, consumed: Date.now() });
			return Promise.resolve();
		},
		destroy: (id) => {
			store.delete(id);
			return Promise.resolve();
		},
		revokeByGrantId: (grantId) => {
			for (const [id, payload] of store) if (payload.grantId === grantId) store.delete(id);
			return Promise.resolve();
		},
	};
}

export async function testRealmProvider(
	realm = 'acme',
	events?: ProviderEvents,
	// The system realm must require MFA; tests that sign in there record `otp` in `amr`.
	mfa: MfaPolicy | undefined = realm === 'system'
		? { required: true, hasFactor: () => Promise.resolve(true) }
		: undefined,
	findAccount: (sub: string) => AccountView | undefined = (sub) =>
		sub === ACCOUNT.id ? ACCOUNT : undefined,
	realmClients: Readonly<Record<string, AdapterPayload>> = TEST_CLIENTS,
): Promise<RealmProvider> {
	// Both algorithms, as ensureSigningKeys provides them (B1.8); RS256 is the client default.
	const keys = await Promise.all([generateSigningKey('RS256'), generateSigningKey('ES256')]);
	const adapters = new Map<string, Adapter>();
	const clients = clientAdapter((clientId) => Promise.resolve(realmClients[clientId]));
	return createRealmProvider(
		{
			realm,
			publicAuthUrl: PUBLIC_AUTH_URL,
			cookieKeys: ['test-cookie-key-generated-at-runtime-0123456789'],
			jwks: keys.map((key) => key.privateJwk),
			adapter: (model) => {
				if (model === 'Client') return clients;
				let adapter = adapters.get(model);
				if (adapter === undefined) {
					adapter = memoryAdapter();
					adapters.set(model, adapter);
				}
				return adapter;
			},
			...(events === undefined ? {} : { events }),
			...(mfa === undefined ? {} : { mfa }),
			findAccount: accountFinder((sub) => Promise.resolve(findAccount(sub))),
		},
		`${realm}-id`,
		realmSettings.parse({ registration: { enabled: realm === 'acme' } }),
	);
}
