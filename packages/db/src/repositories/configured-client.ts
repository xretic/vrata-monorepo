// SPDX-License-Identifier: Apache-2.0
// Clients of our own apps, written from the configuration of the installation: by the console job
// in production and by the seed in development.

import { encrypt, type Keyring } from '@vrata/crypto';
import { eq, sql } from 'drizzle-orm';
import { oidcClients, realms } from '../schema/index.js';
import type { Database } from './audit.js';
import { clientSecretAad } from './client-admin.js';

export interface ConfiguredClient {
	readonly clientId: string;
	readonly name: string;
	/** Origin of the app. */
	readonly url: string;
	readonly secret: string;
	/**
	 * The paths of its pages for links in e-mails (SEC-API-06), for an application of an organization. Without
	 * them it is an app of ours that sends people to the sign-in pages: only the console.
	 */
	readonly pages?: { readonly verifyEmail: string; readonly resetPassword: string };
}

export async function realmIdOf(tx: Database, slug: string): Promise<string> {
	const [realm] = await tx.select({ id: realms.id }).from(realms).where(eq(realms.slug, slug));
	if (realm === undefined) throw new Error(`realm ${slug} is missing`);
	return realm.id;
}

/** The metadata document of the client as configured. */
export function configuredMetadata(
	client: Pick<ConfiguredClient, 'name' | 'url' | 'pages'>,
): Record<string, unknown> {
	if (client.pages !== undefined) return { client_name: client.name };
	return {
		client_name: client.name,
		redirect_uris: [`${client.url}/auth/callback`],
		post_logout_redirect_uris: [`${client.url}/`],
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code'],
		token_endpoint_auth_method: 'client_secret_basic',
	};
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
		firstParty: client.pages === undefined,
		verifyEmailUri: client.pages ? `${client.url}${client.pages.verifyEmail}` : null,
		resetPasswordUri: client.pages ? `${client.url}${client.pages.resetPassword}` : null,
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
