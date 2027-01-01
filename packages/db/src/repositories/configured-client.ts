// SPDX-License-Identifier: Apache-2.0
// Clients of our own apps, written from the configuration of the installation: by the console job
// in production and by the seed in development.

import { encrypt, type Keyring } from '@vrata/crypto';
import { eq, sql } from 'drizzle-orm';
import { oidcClients, realms } from '../schema/index.js';
import type { Database } from './audit.js';
import { clientMetadata, clientSecretAad } from './client-admin.js';

export interface ConfiguredClient {
	readonly clientId: string;
	readonly name: string;
	/** Origin of the app; all of them use the same paths. */
	readonly url: string;
	readonly secret: string;
	readonly firstParty: boolean;
	/** Turns the headless API on (SEC-API-02): the paths of the app that links in e-mails lead to. */
	readonly headless?: { readonly verifyEmail: string; readonly resetPassword: string };
}

export async function realmIdOf(tx: Database, slug: string): Promise<string> {
	const [realm] = await tx.select({ id: realms.id }).from(realms).where(eq(realms.slug, slug));
	if (realm === undefined) throw new Error(`realm ${slug} is missing`);
	return realm.id;
}

/** The metadata document of the client as configured. */
export function configuredMetadata(
	client: Pick<ConfiguredClient, 'name' | 'url'>,
): Record<string, unknown> {
	return clientMetadata(
		{
			name: client.name,
			redirectUris: [`${client.url}/auth/callback`],
			postLogoutRedirectUris: [`${client.url}/`],
			grantTypes: ['authorization_code', 'refresh_token'],
		},
		'confidential',
	);
}

/** Writes the client as configured, whatever a run with other URLs or secrets left behind. */
export async function putClient(
	tx: Database,
	keyring: Keyring,
	realmId: string,
	client: ConfiguredClient,
): Promise<void> {
	const values = {
		metadata: configuredMetadata(client),
		secretEnc: encrypt(
			keyring,
			new TextEncoder().encode(client.secret),
			clientSecretAad(client.clientId),
		),
		firstParty: client.firstParty,
		// Off unless asked for: the console sends people to the pages of the login app.
		headless: client.headless !== undefined,
		verifyEmailUri: client.headless ? `${client.url}${client.headless.verifyEmail}` : null,
		resetPasswordUri: client.headless ? `${client.url}${client.headless.resetPassword}` : null,
	};
	const [written] = await tx
		.insert(oidcClients)
		.values({ id: client.clientId, realmId, ...values })
		.onConflictDoUpdate({
			target: oidcClients.id,
			set: { ...values, updatedAt: sql`now()` },
			// Client IDs are unique across realms: never take over somebody else's.
			setWhere: eq(oidcClients.realmId, realmId),
		})
		.returning({ id: oidcClients.id });
	if (written === undefined) {
		throw new Error(`client ${client.clientId} already exists in another realm`);
	}
}
