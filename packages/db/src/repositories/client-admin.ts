// SPDX-License-Identifier: Apache-2.0
// Client management for admin-api (B1.20). Metadata is built here from a validated spec, never
// taken as free JSON from the caller, so only what Phase 1 supports reaches oidc-provider:
// authorization code with PKCE (enforced by the provider), exact redirect URIs (SEC-PROT-03).
// Secrets are generated here, encrypted at once and returned exactly once (services.md).

import { encrypt, randomToken, type Keyring } from '@vrata/crypto';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { oidcClients, realms } from '../schema/index.js';
import type { Database } from './audit.js';
import { SYSTEM_REALM } from './bootstrap.js';
import { withEvents } from './outbox.js';

export type ClientType = 'confidential' | 'public';
export type ClientGrantType = 'authorization_code' | 'refresh_token' | 'client_credentials';

export interface ClientSpec {
	readonly name: string;
	readonly redirectUris: readonly string[];
	readonly postLogoutRedirectUris: readonly string[];
	readonly grantTypes: readonly ClientGrantType[];
}

export interface ClientSummary extends ClientSpec {
	readonly clientId: string;
	readonly type: ClientType;
	readonly firstParty: boolean;
	/** May call the headless sign-in API (ADR-0022). */
	readonly headless: boolean;
	readonly verifyEmailUri: string | null;
	readonly resetPasswordUri: string | null;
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

const GRANT_TYPES: readonly unknown[] = [
	'authorization_code',
	'refresh_token',
	'client_credentials',
] satisfies ClientGrantType[];
const isGrantType = (value: unknown): value is ClientGrantType => GRANT_TYPES.includes(value);

/**
 * The stored document, read back leniently, field by field: a value this version does not know
 * must hide neither the client's other fields (saving the form would lose them) nor the other
 * clients of the page. Unknown keys stay with oidc-provider.
 */
const storedMetadata = z.looseObject({
	client_name: z.string().optional().catch(undefined),
	redirect_uris: z.array(z.string()).default([]).catch([]),
	post_logout_redirect_uris: z.array(z.string()).default([]).catch([]),
	grant_types: z
		.array(z.unknown())
		.default(['authorization_code'])
		.catch([])
		.transform((values) => values.filter(isGrantType)),
});

/** The metadata document oidc-provider reads, for a client this API can describe. */
export function clientMetadata(spec: ClientSpec, type: ClientType): Record<string, unknown> {
	return {
		client_name: spec.name,
		redirect_uris: [...spec.redirectUris],
		post_logout_redirect_uris: [...spec.postLogoutRedirectUris],
		grant_types: [...spec.grantTypes],
		// client_credentials alone issues no code, so it has no response type.
		response_types: spec.grantTypes.includes('authorization_code') ? ['code'] : [],
		token_endpoint_auth_method: type === 'confidential' ? 'client_secret_basic' : 'none',
	};
}

const columns = {
	id: oidcClients.id,
	metadata: oidcClients.metadata,
	confidential: sql<boolean>`${oidcClients.secretEnc} is not null`,
	firstParty: oidcClients.firstParty,
	headless: oidcClients.headless,
	verifyEmailUri: oidcClients.verifyEmailUri,
	resetPasswordUri: oidcClients.resetPasswordUri,
	createdAt: oidcClients.createdAt,
	updatedAt: oidcClients.updatedAt,
};

interface Row {
	readonly id: string;
	readonly metadata: unknown;
	readonly confidential: boolean;
	readonly firstParty: boolean;
	readonly headless: boolean;
	readonly verifyEmailUri: string | null;
	readonly resetPasswordUri: string | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

function summaryOf(row: Row): ClientSummary {
	const parsed = storedMetadata.safeParse(row.metadata);
	const metadata = parsed.success ? parsed.data : storedMetadata.parse({});
	return Object.freeze({
		clientId: row.id,
		name: metadata.client_name ?? row.id,
		type: row.confidential ? 'confidential' : 'public',
		firstParty: row.firstParty,
		headless: row.headless,
		verifyEmailUri: row.verifyEmailUri,
		resetPasswordUri: row.resetPasswordUri,
		redirectUris: Object.freeze(metadata.redirect_uris),
		postLogoutRedirectUris: Object.freeze(metadata.post_logout_redirect_uris),
		grantTypes: Object.freeze(metadata.grant_types),
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	});
}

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
	const [row] = await db
		.select(columns)
		.from(oidcClients)
		.where(and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId)))
		.limit(1);
	return row === undefined ? undefined : summaryOf(row);
}

export type CreateClientResult =
	| { readonly ok: true; readonly client: ClientSummary; readonly secret?: string }
	/** `client_id` is unique across realms. */
	| { readonly ok: false; readonly reason: 'client_id_taken' };

export async function createClient(
	db: Database,
	keyring: Keyring,
	realmId: string,
	input: ClientSpec & {
		readonly clientId: string;
		readonly type: ClientType;
		readonly firstParty: boolean;
	},
	actor: AdminActor,
): Promise<CreateClientResult> {
	const secret = input.type === 'confidential' ? randomToken(SECRET_BYTES) : undefined;
	const audit = (outcome: 'success' | 'failure', details: Record<string, unknown>) => ({
		realmId,
		actorType: 'admin' as const,
		actorId: actor.adminId,
		action: 'client.created',
		targetType: 'client',
		targetId: input.clientId,
		outcome,
		details,
		...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
	});
	return withEvents<CreateClientResult>(db, async (tx) => {
		const [row] = await tx
			.insert(oidcClients)
			.values({
				id: input.clientId,
				realmId,
				metadata: clientMetadata(input, input.type),
				secretEnc:
					secret === undefined
						? null
						: encrypt(
								keyring,
								new TextEncoder().encode(secret),
								clientSecretAad(input.clientId),
							),
				firstParty: input.firstParty,
			})
			.onConflictDoNothing({ target: oidcClients.id })
			.returning(columns);
		if (row === undefined) {
			return {
				result: { ok: false, reason: 'client_id_taken' } as const,
				audit: audit('failure', { reason: 'client_id_taken' }),
				events: [],
			};
		}
		return {
			result: {
				ok: true,
				client: summaryOf(row),
				...(secret === undefined ? {} : { secret }),
			},
			audit: audit('success', { type: input.type, firstParty: input.firstParty }),
			events: [],
		};
	});
}

/** Replaces the client's spec; type, first-party and headless flags and secret do not change here. */
export async function updateClient(
	db: Database,
	realmId: string,
	clientId: string,
	spec: ClientSpec,
	actor: AdminActor,
): Promise<ClientSummary | undefined> {
	return withEvents(db, async (tx) => {
		const [current] = await tx
			.select(columns)
			.from(oidcClients)
			.where(and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId)))
			.for('update');
		if (current === undefined) {
			return {
				result: undefined,
				audit: notFound(realmId, clientId, 'client.updated', actor),
				events: [],
			};
		}
		const type: ClientType = current.confidential ? 'confidential' : 'public';
		// Keys this API does not manage (none in Phase 1, maybe set by the seed) are kept.
		const kept = z.looseObject({}).safeParse(current.metadata);
		const metadata = { ...(kept.success ? kept.data : {}), ...clientMetadata(spec, type) };
		const [row] = await tx
			.update(oidcClients)
			.set({ metadata, updatedAt: sql`now()` })
			.where(and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId)))
			.returning(columns);
		const before = summaryOf(current);
		const changed = (
			['name', 'redirectUris', 'postLogoutRedirectUris', 'grantTypes'] as const
		).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(spec[key]));
		return {
			result: row === undefined ? undefined : summaryOf(row),
			audit: {
				realmId,
				actorType: 'admin',
				actorId: actor.adminId,
				action: 'client.updated',
				targetType: 'client',
				targetId: clientId,
				outcome: 'success',
				details: { changed },
				...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
			},
			events: [],
		};
	});
}

export type HeadlessChangeResult =
	| { readonly ok: true; readonly client: ClientSummary }
	| { readonly ok: false; readonly reason: 'not_found' | 'public_client' | 'system_realm' };

/** One change of what a client may do on the headless API; `gives`: it adds something. */
interface HeadlessChange {
	readonly action: string;
	readonly gives: boolean;
	readonly set: Partial<Pick<ClientSummary, 'headless' | 'verifyEmailUri' | 'resetPasswordUri'>>;
	readonly details: Record<string, unknown>;
}

/**
 * Never for a public client, which cannot prove who it is, and never in the `system` realm:
 * administrators sign in on Vrata's page. Taking something away is always possible.
 */
function changeHeadless(
	db: Database,
	realmId: string,
	clientId: string,
	{ action, gives, set, details }: HeadlessChange,
	actor: AdminActor,
): Promise<HeadlessChangeResult> {
	const own = and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, clientId));
	return withEvents<HeadlessChangeResult>(db, async (tx) => {
		const refuse = (reason: 'not_found' | 'public_client' | 'system_realm') => ({
			result: { ok: false, reason } as const,
			audit: { ...notFound(realmId, clientId, action, actor), details: { reason } },
			events: [],
		});
		const [current] = await tx
			.select({ confidential: columns.confidential, realm: realms.slug })
			.from(oidcClients)
			.innerJoin(realms, eq(realms.id, oidcClients.realmId))
			.where(own);
		if (current === undefined) return refuse('not_found');
		if (gives && !current.confidential) return refuse('public_client');
		if (gives && current.realm === SYSTEM_REALM.slug) return refuse('system_realm');
		const [row] = await tx
			.update(oidcClients)
			.set({ ...set, updatedAt: sql`now()` })
			.where(own)
			.returning(columns);
		if (row === undefined) return refuse('not_found');
		return {
			result: { ok: true, client: summaryOf(row) },
			audit: {
				realmId,
				actorType: 'admin',
				actorId: actor.adminId,
				action,
				targetType: 'client',
				targetId: clientId,
				outcome: 'success',
				details,
				...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
			},
			events: [],
		};
	});
}

/** SEC-API-02: lets a client call the headless sign-in API, or stops it. */
export function setClientHeadless(
	db: Database,
	realmId: string,
	clientId: string,
	enabled: boolean,
	actor: AdminActor,
): Promise<HeadlessChangeResult> {
	return changeHeadless(
		db,
		realmId,
		clientId,
		{
			action: 'client.headless_changed',
			gives: enabled,
			set: { headless: enabled },
			details: { enabled },
		},
		actor,
	);
}

/** Where the links of a site go. Exact `https` URLs, checked by the caller and by the table. */
export interface EmailLinkPages {
	readonly verifyEmailUri: string | null;
	readonly resetPasswordUri: string | null;
}

/** SEC-API-06: the pages of the site that links in e-mails lead to. */
export function setClientEmailLinks(
	db: Database,
	realmId: string,
	clientId: string,
	{ verifyEmailUri, resetPasswordUri }: EmailLinkPages,
	actor: AdminActor,
): Promise<HeadlessChangeResult> {
	const pages = { verifyEmailUri, resetPasswordUri };
	return changeHeadless(
		db,
		realmId,
		clientId,
		{
			action: 'client.email_links_changed',
			gives: verifyEmailUri !== null || resetPasswordUri !== null,
			set: pages,
			// The addresses too: whoever owns such a page gets one-time tokens.
			details: pages,
		},
		actor,
	);
}

export type RotateSecretResult =
	| { readonly ok: true; readonly secret: string }
	| { readonly ok: false; readonly reason: 'not_found' | 'public_client' };

/** A new secret replaces the old one at once; the old one stops working on the next request. */
export async function rotateClientSecret(
	db: Database,
	keyring: Keyring,
	realmId: string,
	clientId: string,
	actor: AdminActor,
): Promise<RotateSecretResult> {
	const secret = randomToken(SECRET_BYTES);
	return withEvents<RotateSecretResult>(db, async (tx) => {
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
			.where(
				and(
					eq(oidcClients.realmId, realmId),
					eq(oidcClients.id, clientId),
					sql`${oidcClients.secretEnc} is not null`,
				),
			)
			.returning({ id: oidcClients.id });
		if (row !== undefined) {
			return {
				result: { ok: true, secret } as const,
				audit: {
					realmId,
					actorType: 'admin',
					actorId: actor.adminId,
					action: 'client.secret_rotated',
					targetType: 'client',
					targetId: clientId,
					outcome: 'success',
					...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
				},
				events: [],
			};
		}
		const exists = await getClient(tx, realmId, clientId);
		const reason = exists === undefined ? 'not_found' : 'public_client';
		return {
			result: { ok: false, reason } as const,
			audit: {
				...notFound(realmId, clientId, 'client.secret_rotated', actor),
				details: { reason },
			},
			events: [],
		};
	});
}

function notFound(realmId: string, clientId: string, action: string, actor: AdminActor) {
	return {
		realmId,
		actorType: 'admin' as const,
		actorId: actor.adminId,
		action,
		targetType: 'client',
		targetId: clientId,
		outcome: 'failure' as const,
		details: { reason: 'not_found' },
		...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
	};
}
