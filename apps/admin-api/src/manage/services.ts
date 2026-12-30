// SPDX-License-Identifier: Apache-2.0
// What the v1 controllers need from storage (B1.20), with the database and keyring bound in.
// Tests replace it with an in-memory fake; production wires @vrata/db.

import type { RealmBrandingRequest } from '@vrata/contracts/branding';
import type { Keyring } from '@vrata/crypto';
import {
	createClient,
	createRealm,
	findRealmBySlug,
	getClient,
	getRealmBranding,
	getUser,
	listClients,
	listRealms,
	queryAuditEvents,
	revokeUserSessions,
	rotateClientSecret,
	searchUsers,
	setClientEmailLinks,
	setClientHeadless,
	setRealmBranding,
	setUserStatus,
	updateClient,
	type AdminActor,
	type AuditQuery,
	type AuditRecord,
	type ClientSpec,
	type ClientSummary,
	type ClientType,
	type CreateClientResult,
	type EmailLinkPages,
	type HeadlessChangeResult,
	type CreateRealmResult,
	type Database,
	type NewRealm,
	type RealmSummary,
	type RotateSecretResult,
	type UserCommandResult,
	type UserDetails,
	type UserSummary,
} from '@vrata/db';

export interface AdminServices {
	findRealm(slug: string): Promise<{ readonly id: string } | undefined>;
	listRealms(page: {
		limit: number;
		after?: string | undefined;
	}): Promise<readonly RealmSummary[]>;
	createRealm(input: NewRealm, actor: AdminActor): Promise<CreateRealmResult>;
	getRealmBranding(realmId: string): Promise<RealmBrandingRequest | undefined>;
	setRealmBranding(
		realmId: string,
		branding: RealmBrandingRequest,
		actor: AdminActor,
	): Promise<RealmBrandingRequest>;
	listClients(
		realmId: string,
		page: { limit: number; after?: string | undefined },
	): Promise<readonly ClientSummary[]>;
	getClient(realmId: string, clientId: string): Promise<ClientSummary | undefined>;
	createClient(
		realmId: string,
		input: ClientSpec & { clientId: string; type: ClientType; firstParty: boolean },
		actor: AdminActor,
	): Promise<CreateClientResult>;
	updateClient(
		realmId: string,
		clientId: string,
		spec: ClientSpec,
		actor: AdminActor,
	): Promise<ClientSummary | undefined>;
	setClientHeadless(
		realmId: string,
		clientId: string,
		enabled: boolean,
		actor: AdminActor,
	): Promise<HeadlessChangeResult>;
	setClientEmailLinks(
		realmId: string,
		clientId: string,
		pages: EmailLinkPages,
		actor: AdminActor,
	): Promise<HeadlessChangeResult>;
	rotateClientSecret(
		realmId: string,
		clientId: string,
		actor: AdminActor,
	): Promise<RotateSecretResult>;
	searchUsers(
		realmId: string,
		query: { limit: number; after?: string | undefined; email?: string | undefined },
	): Promise<readonly UserSummary[]>;
	getUser(realmId: string, userId: string): Promise<UserDetails | undefined>;
	setUserStatus(
		realmId: string,
		userId: string,
		status: 'active' | 'disabled',
		actor: AdminActor,
	): Promise<UserCommandResult>;
	revokeUserSessions(
		realmId: string,
		userId: string,
		actor: AdminActor,
	): Promise<UserCommandResult>;
	queryAudit(realmId: string, query: AuditQuery): Promise<readonly AuditRecord[]>;
}

export function createAdminServices(db: Database, keyring: Keyring): AdminServices {
	return {
		findRealm: (slug) => findRealmBySlug(db, slug),
		listRealms: (page) => listRealms(db, page),
		createRealm: (input, actor) => createRealm(db, input, actor),
		getRealmBranding: (realmId) => getRealmBranding(db, realmId),
		setRealmBranding: (realmId, branding, actor) =>
			setRealmBranding(db, realmId, branding, actor),
		listClients: (realmId, page) => listClients(db, realmId, page),
		getClient: (realmId, clientId) => getClient(db, realmId, clientId),
		createClient: (realmId, input, actor) => createClient(db, keyring, realmId, input, actor),
		updateClient: (realmId, clientId, spec, actor) =>
			updateClient(db, realmId, clientId, spec, actor),
		setClientHeadless: (realmId, clientId, enabled, actor) =>
			setClientHeadless(db, realmId, clientId, enabled, actor),
		setClientEmailLinks: (realmId, clientId, pages, actor) =>
			setClientEmailLinks(db, realmId, clientId, pages, actor),
		rotateClientSecret: (realmId, clientId, actor) =>
			rotateClientSecret(db, keyring, realmId, clientId, actor),
		searchUsers: (realmId, query) => searchUsers(db, realmId, query),
		getUser: (realmId, userId) => getUser(db, realmId, userId),
		setUserStatus: (realmId, userId, status, actor) =>
			setUserStatus(db, realmId, userId, status, actor),
		revokeUserSessions: (realmId, userId, actor) =>
			revokeUserSessions(db, realmId, userId, actor),
		queryAudit: (realmId, query) => queryAuditEvents(db, realmId, query),
	};
}
