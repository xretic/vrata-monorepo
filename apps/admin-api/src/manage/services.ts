// SPDX-License-Identifier: Apache-2.0
// What the v1 controllers need from storage (B1.20), with the database and keyring bound in.
// Tests replace it with an in-memory fake; production wires @vrata/db.

import type { Keyring } from '@vrata/crypto';
import {
	answerInvitation,
	createClient,
	createInvitation,
	createRealm,
	findRealmBySlug,
	getClient,
	getUser,
	listClients,
	listInvitations,
	listInvitationsFor,
	listMembers,
	listRealms,
	queryAuditEvents,
	removeMember,
	revokeUserSessions,
	rotateClientSecret,
	setAvatar,
	searchUsers,
	setMemberRole,
	setUserStatus,
	updateClient,
	withdrawInvitation,
	type AdminActor,
	type AdminRole,
	type AnswerResult,
	type AuditQuery,
	type AuditRecord,
	type ClientSpec,
	type ClientSummary,
	type CreateClientResult,
	type CreateRealmResult,
	type Database,
	type InviteResult,
	type MemberResult,
	type NewRealm,
	type PendingInvitation,
	type RealmListItem,
	type RealmMember,
	type ReceivedInvitation,
	type RotateSecretResult,
	type UpdateClientResult,
	type UserCommandResult,
	type UserDetails,
	type UserSummary,
} from '@vrata/db';
import type { AvatarFile, Avatars } from '@vrata/storage';
import { createAvatarChanger, type ChangeAvatar } from './avatars.js';
import { SYSTEM_REALM } from '../auth/permissions.js';

export interface AdminServices {
	findRealm(slug: string): Promise<{ readonly id: string } | undefined>;
	listRealms(query: {
		limit: number;
		after?: string | undefined;
		memberId: string;
		onlyTheirs: boolean;
		slug?: string | undefined;
	}): Promise<readonly RealmListItem[]>;
	createRealm(
		input: NewRealm,
		actor: AdminActor,
		maxCreated: number | undefined,
	): Promise<CreateRealmResult>;
	listMembers(
		realmId: string,
		page: { limit: number; after?: string | undefined },
	): Promise<readonly RealmMember[]>;
	setMemberRole(
		realmId: string,
		userId: string,
		role: AdminRole,
		actor: AdminActor,
	): Promise<MemberResult>;
	removeMember(realmId: string, userId: string, actor: AdminActor): Promise<MemberResult>;
	listInvitations(realmId: string): Promise<readonly PendingInvitation[]>;
	createInvitation(
		realmId: string,
		input: { email: string; role: AdminRole },
		actor: AdminActor,
	): Promise<InviteResult>;
	withdrawInvitation(
		realmId: string,
		invitationId: string,
		actor: AdminActor,
	): Promise<MemberResult>;
	listInvitationsFor(userId: string): Promise<readonly ReceivedInvitation[]>;
	answerInvitation(
		invitationId: string,
		answer: 'accepted' | 'declined',
		actor: AdminActor,
	): Promise<AnswerResult>;
	listClients(
		realmId: string,
		page: { limit: number; after?: string | undefined },
	): Promise<readonly ClientSummary[]>;
	getClient(realmId: string, clientId: string): Promise<ClientSummary | undefined>;
	createClient(
		realmId: string,
		input: ClientSpec & { clientId: string },
		actor: AdminActor,
	): Promise<CreateClientResult>;
	updateClient(
		realmId: string,
		clientId: string,
		spec: ClientSpec,
		actor: AdminActor,
	): Promise<UpdateClientResult>;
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
	/** A user of the `system` realm. Only for the caller's own ID. */
	getOwnAccount(userId: string): Promise<UserDetails | undefined>;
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
	readonly changeAvatar: ChangeAvatar;
	readAvatar(realmId: string, name: string): Promise<AvatarFile | undefined>;
	queryAudit(realmId: string, query: AuditQuery): Promise<readonly AuditRecord[]>;
}

export function createAdminServices(
	db: Database,
	keyring: Keyring,
	avatars: Avatars,
	/** See `AvatarChangerDeps`. */
	leftBehind: (error: unknown) => void,
): AdminServices {
	return {
		findRealm: (slug) => findRealmBySlug(db, slug),
		listRealms: (page) => listRealms(db, page),
		createRealm: (input, actor, maxCreated) => createRealm(db, input, actor, maxCreated),
		listMembers: (realmId, page) => listMembers(db, realmId, page),
		setMemberRole: (realmId, userId, role, actor) =>
			setMemberRole(db, realmId, userId, role, actor),
		removeMember: (realmId, userId, actor) => removeMember(db, realmId, userId, actor),
		listInvitations: (realmId) => listInvitations(db, realmId),
		createInvitation: (realmId, input, actor) => createInvitation(db, realmId, input, actor),
		withdrawInvitation: (realmId, invitationId, actor) =>
			withdrawInvitation(db, realmId, invitationId, actor),
		listInvitationsFor: (userId) => listInvitationsFor(db, userId),
		answerInvitation: (invitationId, answer, actor) =>
			answerInvitation(db, invitationId, answer, actor),
		listClients: (realmId, page) => listClients(db, realmId, page),
		getClient: (realmId, clientId) => getClient(db, realmId, clientId),
		createClient: (realmId, input, actor) => createClient(db, keyring, realmId, input, actor),
		updateClient: (realmId, clientId, spec, actor) =>
			updateClient(db, realmId, clientId, spec, actor),
		rotateClientSecret: (realmId, clientId, actor) =>
			rotateClientSecret(db, keyring, realmId, clientId, actor),
		searchUsers: (realmId, query) => searchUsers(db, realmId, query),
		getUser: (realmId, userId) => getUser(db, realmId, userId),
		getOwnAccount: async (userId) => {
			const realm = await findRealmBySlug(db, SYSTEM_REALM);
			return realm && getUser(db, realm.id, userId);
		},
		setUserStatus: (realmId, userId, status, actor) =>
			setUserStatus(db, realmId, userId, status, actor),
		revokeUserSessions: (realmId, userId, actor) =>
			revokeUserSessions(db, realmId, userId, actor),
		changeAvatar: createAvatarChanger({
			avatars,
			set: (realmId, owner, name, actor) => setAvatar(db, realmId, owner, name, actor),
			leftBehind,
		}),
		readAvatar: (realmId, name) => avatars.read(realmId, name),
		queryAudit: (realmId, query) => queryAuditEvents(db, realmId, query),
	};
}
