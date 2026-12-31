// SPDX-License-Identifier: Apache-2.0
// OIDC clients per realm (B1.9). Metadata is stored as JSON and validated on the way out; the
// client secret is envelope-encrypted (AAD = oidc_clients/secret_enc/client_id) because
// client_secret_basic/post need the plain value for comparison inside oidc-provider.

import { decrypt, encrypt, type Keyring } from '@vrata/crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { oidcClients } from '../schema/index.js';
import type { Database } from './audit.js';
import { clientSecretAad } from './client-admin.js';

/** Identity, secret and flags come from columns, never from the metadata document. */
const RESERVED = [
	'client_id',
	'client_secret',
	'first_party',
	'link_pages',
	'client_secret_expires_at',
] as const;

const metadataSchema = z
	.record(z.string(), z.unknown())
	.refine((metadata) => RESERVED.every((key) => !(key in metadata)), {
		error: 'client metadata must not contain client_id, client_secret, first_party or link_pages',
	});

/** Client metadata as `oidc-provider` reads it from its adapter. */
export type ClientMetadata = Readonly<Record<string, unknown>> & {
	readonly client_id: string;
	readonly client_secret?: string;
	readonly first_party: boolean;
	/** Whether the site has registered its pages for links in e-mails (SEC-API-06). */
	readonly link_pages: boolean;
};

/** idp: one client of one realm, or undefined. A client of another realm is never returned. */
export async function findClient(
	db: Database,
	keyring: Keyring,
	realmId: string,
	clientId: string,
): Promise<ClientMetadata | undefined> {
	const [row] = await db
		.select({
			id: oidcClients.id,
			metadata: oidcClients.metadata,
			secretEnc: oidcClients.secretEnc,
			firstParty: oidcClients.firstParty,
			verifyEmailUri: oidcClients.verifyEmailUri,
			resetPasswordUri: oidcClients.resetPasswordUri,
		})
		.from(oidcClients)
		.where(and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId)))
		.limit(1);
	if (row === undefined) return undefined;
	const metadata = metadataSchema.parse(row.metadata);
	const secret =
		row.secretEnc === null
			? undefined
			: new TextDecoder().decode(decrypt(keyring, row.secretEnc, clientSecretAad(row.id)));
	return Object.freeze({
		...metadata,
		client_id: row.id,
		...(secret === undefined ? {} : { client_secret: secret }),
		first_party: row.firstParty,
		link_pages: row.verifyEmailUri !== null && row.resetPasswordUri !== null,
	});
}

export interface NewClient {
	readonly realmId: string;
	readonly clientId: string;
	readonly metadata: Readonly<Record<string, unknown>>;
	/** Plain secret for confidential clients; encrypted before it is stored. */
	readonly secret?: string;
	readonly firstParty?: boolean;
}

/** admin-api and seed: stores a client with its secret encrypted. */
export async function insertClient(
	db: Database,
	keyring: Keyring,
	client: NewClient,
): Promise<void> {
	const metadata = metadataSchema.parse(client.metadata);
	await db.insert(oidcClients).values({
		id: client.clientId,
		realmId: client.realmId,
		metadata,
		secretEnc:
			client.secret === undefined
				? null
				: encrypt(
						keyring,
						new TextEncoder().encode(client.secret),
						clientSecretAad(client.clientId),
					),
		firstParty: client.firstParty ?? false,
	});
}
