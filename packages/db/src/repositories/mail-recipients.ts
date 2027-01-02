// SPDX-License-Identifier: Apache-2.0
// Who an e-mail goes to (B1.17). Events carry only the user's ID, so the worker looks up the
// address at the moment it sends: a changed address or a disabled account counts at once.

import { and, eq } from 'drizzle-orm';
import { oidcClients, realms, users } from '../schema/index.js';
import type { Database } from './audit.js';
import type { RealmRef } from './realms.js';

export interface MailRecipient {
	readonly email: string;
	readonly emailVerified: boolean;
	/** Somebody who reads its mail confirmed the address, not only an administrator. */
	readonly addressProven: boolean;
	readonly active: boolean;
	readonly realm: RealmRef;
	/** Somebody made this organization for themselves (ADR-0024), so nobody has vouched for it. */
	readonly selfService: boolean;
}

/** Undefined when the realm has no such user (any more). */
export async function findMailRecipient(
	db: Database,
	realmId: string,
	userId: string,
): Promise<MailRecipient | undefined> {
	const [row] = await db
		.select({
			email: users.email,
			emailVerifiedAt: users.emailVerifiedAt,
			emailVouched: users.emailVouched,
			status: users.status,
			createdBy: realms.createdBy,
			realm: {
				id: realms.id,
				slug: realms.slug,
				displayName: realms.displayName,
				settings: realms.settings,
			},
		})
		.from(users)
		.innerJoin(realms, eq(realms.id, users.realmId))
		.where(and(eq(users.realmId, realmId), eq(users.id, userId)))
		.limit(1);
	if (row === undefined) return undefined;
	return {
		email: row.email,
		emailVerified: row.emailVerifiedAt !== null,
		addressProven: row.emailVerifiedAt !== null && !row.emailVouched,
		active: row.status === 'active',
		realm: row.realm,
		selfService: row.createdBy !== null,
	};
}

/** Null: the client has no such page. Only the console, whose links lead to the login app. */
export interface EmailLinkPages {
	readonly verifyEmailUri: string | null;
	readonly resetPasswordUri: string | null;
}

/**
 * SEC-API-06: the pages of the site that asked for a mail. Read when the mail is sent and inside the realm
 * of the event: a client that belongs to another organization gets no token.
 */
export async function findEmailLinkPages(
	db: Database,
	realmId: string,
	clientId: string,
): Promise<EmailLinkPages | undefined> {
	const [row] = await db
		.select({
			verifyEmailUri: oidcClients.verifyEmailUri,
			resetPasswordUri: oidcClients.resetPasswordUri,
		})
		.from(oidcClients)
		.where(and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId)))
		.limit(1);
	return row;
}
