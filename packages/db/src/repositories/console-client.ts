// SPDX-License-Identifier: Apache-2.0
// The client of the admin console in the `system` realm. Nobody can create it through admin-api,
// which takes tokens of exactly this client only, so a job of the deployment does, as vrata_owner.
// It creates no user: the first administrator comes from `vrata admin bootstrap` (SEC-AUTH-11).

import { isDeepStrictEqual } from 'node:util';
import { decrypt, safeEqual, type Keyring } from '@vrata/crypto';
import { and, eq } from 'drizzle-orm';
import { oidcClients, realms } from '../schema/index.js';
import { appendAuditEvent, type Database } from './audit.js';
import { SYSTEM_REALM } from './bootstrap.js';
import { clientSecretAad } from './client-admin.js';
import {
	configuredMetadata,
	putClient,
	realmIdOf,
	type ConfiguredClient,
} from './configured-client.js';

/** The only client of the `system` realm: the idp serves no other one there (SEC-API-02). */
export const CONSOLE_CLIENT_ID = 'console';

export interface ConsoleClientInput {
	/** Public origin of the console. */
	readonly url: string;
	/** Plain client secret, as the console has it in its secret file. */
	readonly secret: string;
}

export type ConsoleClientResult = 'created' | 'updated' | 'unchanged';

/** Shared with the development seed. */
export const consoleClient = (input: ConsoleClientInput): ConfiguredClient => ({
	clientId: CONSOLE_CLIENT_ID,
	name: 'Vrata Console',
	url: input.url,
	secret: input.secret,
});

function sameSecret(keyring: Keyring, stored: Uint8Array | null, client: ConfiguredClient) {
	if (stored === null) return false;
	try {
		return safeEqual(
			decrypt(keyring, stored, clientSecretAad(client.clientId)),
			new TextEncoder().encode(client.secret),
		);
	} catch {
		// Its KEK is gone: nobody can use the stored value any more.
		return false;
	}
}

/** Runs at every start of the installation; writes, and records, only a difference. */
export async function putConsoleClient(
	db: Database,
	keyring: Keyring,
	input: ConsoleClientInput,
): Promise<ConsoleClientResult> {
	const client = consoleClient(input);
	return db.transaction(async (tx) => {
		await tx.insert(realms).values(SYSTEM_REALM).onConflictDoNothing({ target: realms.slug });
		const realmId = await realmIdOf(tx, SYSTEM_REALM.slug);
		const [current] = await tx
			.select({
				metadata: oidcClients.metadata,
				secretEnc: oidcClients.secretEnc,
				firstParty: oidcClients.firstParty,
			})
			.from(oidcClients)
			.where(and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, client.clientId)))
			.for('update');

		const changed: string[] = [];
		if (current !== undefined) {
			const settings = { metadata: configuredMetadata(client), firstParty: true };
			const { metadata, firstParty } = current;
			if (!isDeepStrictEqual({ metadata, firstParty }, settings)) changed.push('settings');
			if (!sameSecret(keyring, current.secretEnc, client)) changed.push('secret');
			if (changed.length === 0) return 'unchanged';
		}
		await putClient(tx, keyring, realmId, client);
		await appendAuditEvent(tx, {
			realmId,
			actorType: 'system',
			actorId: 'console-client',
			action: current === undefined ? 'client.created' : 'client.updated',
			targetType: 'client',
			targetId: client.clientId,
			outcome: 'success',
			details: current === undefined ? { firstParty: true } : { changed },
		});
		return current === undefined ? 'created' : 'updated';
	});
}
