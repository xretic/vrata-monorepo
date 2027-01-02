// SPDX-License-Identifier: Apache-2.0
// The applications of an organization for admin-api (B1.20, ADR-0023): backends of sites, each with a
// secret and two pages for links in e-mails. The idp derives everything else that oidc-provider wants to
// know, so nothing a caller sends decides about the protocol. The client of the console in the `system`
// realm comes from the configuration of the installation (console-client.ts) and is only shown here.
// Secrets are generated here, encrypted at once and returned exactly once (services.md).

import { encrypt, randomToken, type Keyring } from '@vrata/crypto';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { oidcClients, realms } from '../schema/index.js';
import type { Database } from './audit.js';
import { SYSTEM_REALM } from './bootstrap.js';
import { withEvents } from './outbox.js';
import { mayChange } from './role-tree.js';

export interface ClientSpec {
	readonly name: string;
	/** SEC-API-06: exact `https` URLs, checked by the caller and by the table. */
	readonly verifyEmailUri: string;
	readonly resetPasswordUri: string;
}

/** What is left out stays as it is at the moment of the change. */
export type ClientChange = { readonly [Key in keyof ClientSpec]?: ClientSpec[Key] | undefined };

export interface ClientSummary {
	readonly clientId: string;
	readonly name: string;
	readonly verifyEmailUri: string | null;
	readonly resetPasswordUri: string | null;
	readonly avatar: string | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

/** Who acts, for the audit event (SEC-DATA-05). */
export interface AdminActor {
	readonly adminId: string;
	readonly requestId?: string;
}

const SECRET_BYTES = 32;

export const clientSecretAad = (clientId: string) => ({
	table: 'oidc_clients',
	column: 'secret_enc',
	rowId: clientId,
});

/** Read back leniently: one odd document must not hide the other clients of the page. */
const storedMetadata = z.looseObject({ client_name: z.string() });

const columns = {
	id: oidcClients.id,
	metadata: oidcClients.metadata,
	verifyEmailUri: oidcClients.verifyEmailUri,
	resetPasswordUri: oidcClients.resetPasswordUri,
	avatar: oidcClients.avatar,
	createdAt: oidcClients.createdAt,
	updatedAt: oidcClients.updatedAt,
};

type Row = Omit<ClientSummary, 'clientId' | 'name'> & {
	readonly id: string;
	readonly metadata: unknown;
};

function summaryOf({ id, metadata, ...row }: Row): ClientSummary {
	const { data } = storedMetadata.safeParse(metadata);
	return Object.freeze({ clientId: id, name: data?.client_name ?? id, ...row });
}

const own = (realmId: string, clientId: string) =>
	and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId));

export async function listClients(
	db: Database,
	realmId: string,
	page: { readonly limit: number; readonly after?: string | undefined },
): Promise<readonly ClientSummary[]> {
	const rows = await db
		.select(columns)
		.from(oidcClients)
		.where(
			and(
				eq(oidcClients.realmId, realmId),
				page.after === undefined ? undefined : gt(oidcClients.id, page.after),
			),
		)
		.orderBy(asc(oidcClients.id))
		.limit(page.limit);
	return Object.freeze(rows.map(summaryOf));
}

export async function getClient(
	db: Database,
	realmId: string,
	clientId: string,
): Promise<ClientSummary | undefined> {
	const [row] = await db.select(columns).from(oidcClients).where(own(realmId, clientId)).limit(1);
	return row === undefined ? undefined : summaryOf(row);
}

type Action = 'client.created' | 'client.updated' | 'client.secret_rotated';

function auditOf(realmId: string, clientId: string, action: Action, actor: AdminActor) {
	return (outcome: 'success' | 'failure', details: Record<string, unknown> = {}) => ({
		realmId,
		actorType: 'admin' as const,
		actorId: actor.adminId,
		action,
		targetType: 'client',
		targetId: clientId,
		outcome,
		details,
		...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
	});
}

/** SEC-API-02: the `system` realm has the console and nothing else. */
export async function isSystem(tx: Database, realmId: string): Promise<boolean> {
	const [realm] = await tx
		.select({ slug: realms.slug })
		.from(realms)
		.where(eq(realms.id, realmId));
	return realm?.slug === SYSTEM_REALM.slug;
}

export type CreateClientResult =
	| { readonly ok: true; readonly client: ClientSummary; readonly secret: string }
	/** `client_id` is unique across realms. */
	| { readonly ok: false; readonly reason: 'client_id_taken' | 'system_realm' | 'forbidden' };

export async function createClient(
	db: Database,
	keyring: Keyring,
	realmId: string,
	input: ClientSpec & { readonly clientId: string },
	actor: AdminActor,
): Promise<CreateClientResult> {
	const { clientId, name, verifyEmailUri, resetPasswordUri } = input;
	const secret = randomToken(SECRET_BYTES);
	const audit = auditOf(realmId, clientId, 'client.created', actor);
	return withEvents<CreateClientResult>(db, async (tx) => {
		const refuse = (reason: 'client_id_taken' | 'system_realm' | 'forbidden') => ({
			result: { ok: false, reason } as const,
			audit: audit('failure', { reason }),
			events: [],
		});
		if (await isSystem(tx, realmId)) return refuse('system_realm');
		// The guard asked before; the request may have waited since (SEC-ORG-04).
		if (!(await mayChange(tx, realmId, actor.adminId, 'manage_applications')))
			return refuse('forbidden');
		const [row] = await tx
			.insert(oidcClients)
			.values({
				id: clientId,
				realmId,
				metadata: { client_name: name },
				secretEnc: encrypt(
					keyring,
					new TextEncoder().encode(secret),
					clientSecretAad(clientId),
				),
				verifyEmailUri,
				resetPasswordUri,
			})
			.onConflictDoNothing({ target: oidcClients.id })
			.returning(columns);
		if (row === undefined) return refuse('client_id_taken');
		return {
			result: { ok: true, client: summaryOf(row), secret },
			// The addresses too: whoever owns such a page gets one-time tokens.
			audit: audit('success', { verifyEmailUri, resetPasswordUri }),
			events: [],
		};
	});
}

export interface ClientRefusal {
	readonly ok: false;
	readonly reason: 'not_found' | 'system_realm' | 'forbidden';
}
export type UpdateClientResult =
	{ readonly ok: true; readonly client: ClientSummary } | ClientRefusal;

/** Replaces what an administrator may choose; the secret does not change here. */
export async function updateClient(
	db: Database,
	realmId: string,
	clientId: string,
	change: ClientChange,
	actor: AdminActor,
): Promise<UpdateClientResult> {
	const audit = auditOf(realmId, clientId, 'client.updated', actor);
	return withEvents<UpdateClientResult>(db, async (tx) => {
		const refuse = (reason: ClientRefusal['reason']) => ({
			result: { ok: false, reason } as const,
			audit: audit('failure', { reason }),
			events: [],
		});
		const [current] = await tx
			.select(columns)
			.from(oidcClients)
			.where(own(realmId, clientId))
			.for('update');
		if (current === undefined) return refuse('not_found');
		if (await isSystem(tx, realmId)) return refuse('system_realm');
		if (!(await mayChange(tx, realmId, actor.adminId, 'manage_applications')))
			return refuse('forbidden');
		const before = summaryOf(current);
		const {
			name = before.name,
			verifyEmailUri = before.verifyEmailUri,
			resetPasswordUri = before.resetPasswordUri,
		} = change;
		const [row] = await tx
			.update(oidcClients)
			.set({
				metadata: { client_name: name },
				verifyEmailUri,
				resetPasswordUri,
				updatedAt: sql`now()`,
			})
			.where(own(realmId, clientId))
			.returning(columns);
		if (row === undefined) return refuse('not_found');
		return {
			result: { ok: true, client: summaryOf(row) },
			audit: audit('success', {
				...(before.name === name ? {} : { name }),
				...(before.verifyEmailUri === verifyEmailUri ? {} : { verifyEmailUri }),
				...(before.resetPasswordUri === resetPasswordUri ? {} : { resetPasswordUri }),
			}),
			events: [],
		};
	});
}

export type RotateSecretResult = { readonly ok: true; readonly secret: string } | ClientRefusal;

/** A new secret replaces the old one at once; the old one stops working on the next request. */
export async function rotateClientSecret(
	db: Database,
	keyring: Keyring,
	realmId: string,
	clientId: string,
	actor: AdminActor,
): Promise<RotateSecretResult> {
	const secret = randomToken(SECRET_BYTES);
	const audit = auditOf(realmId, clientId, 'client.secret_rotated', actor);
	return withEvents<RotateSecretResult>(db, async (tx) => {
		const refuse = (reason: ClientRefusal['reason']) => ({
			result: { ok: false, reason } as const,
			audit: audit('failure', { reason }),
			events: [],
		});
		if (await isSystem(tx, realmId)) return refuse('system_realm');
		if (!(await mayChange(tx, realmId, actor.adminId, 'manage_applications')))
			return refuse('forbidden');
		const [row] = await tx
			.update(oidcClients)
			.set({
				secretEnc: encrypt(
					keyring,
					new TextEncoder().encode(secret),
					clientSecretAad(clientId),
				),
				updatedAt: sql`now()`,
			})
			.where(own(realmId, clientId))
			.returning({ id: oidcClients.id });
		if (row === undefined) return refuse('not_found');
		return { result: { ok: true, secret }, audit: audit('success'), events: [] };
	});
}
