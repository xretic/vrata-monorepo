// SPDX-License-Identifier: Apache-2.0
// What the v1 controllers need from storage (B1.20), with the database and keyring bound in.
// Tests replace it with an in-memory fake; production wires @vrata/db.

import { realmSettings } from '@vrata/contracts/realm-settings';
import type { Keyring } from '@vrata/crypto';
import {
	answerInvitation,
	arrangeRoles,
	createClient,
	createInvitation,
	createRealm,
	createRole,
	deleteRole,
	findRealmSettings,
	findRealmBySlug,
	getClient,
	getUser,
	listClients,
	listInvitations,
	listInvitationsFor,
	listMembers,
	listRealms,
	listRoles,
	mayChange,
	queryAuditEvents,
	removeMember,
	removeUserFactors,
	renameSelf,
	revokeUserSessions,
	rotateClientSecret,
	setAvatar,
	searchUsers,
	setMemberRoles,
	setUserPassword,
	setUserRoles,
	setUserStatus,
	updateClient,
	updateRealm,
	updateRole,
	updateUser,
	withdrawInvitation,
	type AdminActor,
	type AnswerResult,
	type AuditQuery,
	type AuditRecord,
	type ClientChange,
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
	type RealmChange,
	type ReceivedInvitation,
	type RoleListItem,
	type RoleResult,
	type RoleChange,
	type RoleSpec,
	type RotateSecretResult,
	type UpdateClientResult,
	type UpdateUserResult,
	type UserCommandResult,
	type UserDetails,
	type UserRolesResult,
	type UserSummary,
} from '@vrata/db';
import type { PasswordSetter } from '@vrata/passwords';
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
	setMemberRoles(
		realmId: string,
		userId: string,
		roleIds: readonly string[],
		actor: AdminActor,
	): Promise<MemberResult>;
	removeMember(realmId: string, userId: string, actor: AdminActor): Promise<MemberResult>;
	listInvitations(realmId: string): Promise<readonly PendingInvitation[]>;
	createInvitation(
		realmId: string,
		input: { email: string; roleId: string },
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
		change: ClientChange,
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
	updateUser(
		realmId: string,
		userId: string,
		input: Parameters<typeof updateUser>[3],
		actor: AdminActor,
	): Promise<UpdateUserResult>;
	/** The caller's own name. False when the account is gone. */
	renameOwnAccount(
		userId: string,
		displayName: string | null,
		actor: AdminActor,
	): Promise<boolean>;
	/** `weak`: against the rules of the organization. `busy`: too many at once. */
	setUserPassword(
		realmId: string,
		userId: string,
		password: string,
		actor: AdminActor,
	): Promise<UserCommandResult | { readonly ok: false; readonly reason: 'weak' | 'busy' }>;
	removeUserFactors(
		realmId: string,
		userId: string,
		actor: AdminActor,
	): Promise<UserCommandResult>;
	updateRealm(
		realmId: string,
		slug: string,
		change: RealmChange,
		actor: AdminActor,
	): Promise<boolean>;
	listRoles(
		realmId: string,
		adminId: string,
		about: 'team' | 'users',
	): Promise<readonly RoleListItem[]>;
	createRole(
		realmId: string,
		input: RoleSpec & { kind: RoleListItem['kind'] },
		actor: AdminActor,
	): Promise<RoleResult>;
	updateRole(
		realmId: string,
		roleId: string,
		change: RoleChange,
		actor: AdminActor,
	): Promise<RoleResult>;
	deleteRole(realmId: string, roleId: string, actor: AdminActor): Promise<RoleResult>;
	arrangeRoles(
		realmId: string,
		places: readonly { id: string; parentId: string | null }[],
		movedId: string,
		actor: AdminActor,
	): Promise<RoleResult>;
	setUserRoles(
		realmId: string,
		userId: string,
		roleIds: readonly string[],
		actor: AdminActor,
	): Promise<UserRolesResult>;
	revokeUserSessions(
		realmId: string,
		userId: string,
		actor: AdminActor,
	): Promise<UserCommandResult>;
	readonly changeAvatar: ChangeAvatar;
	readAvatar(realmId: string, name: string): Promise<AvatarFile | undefined>;
	queryAudit(realmId: string, query: AuditQuery): Promise<readonly AuditRecord[]>;
}

/**
 * SEC-AUTH-05: one organization or person never holds more than one of the places for hashing a password, so there
 * is always room for others.
 */
export function createTurns() {
	const busy = new Set<string>();
	return async <T>(
		keys: readonly string[],
		work: () => Promise<T>,
	): Promise<T | { readonly ok: false; readonly reason: 'busy' }> => {
		if (keys.some((key) => busy.has(key))) return { ok: false, reason: 'busy' };
		for (const key of keys) busy.add(key);
		try {
			return await work();
		} finally {
			for (const key of keys) busy.delete(key);
		}
	};
}

export function createAdminServices(
	db: Database,
	keyring: Keyring,
	avatars: Avatars,
	newPassword: PasswordSetter,
	/** See `AvatarChangerDeps`. */
	leftBehind: (error: unknown) => void,
): AdminServices {
	const oneAtATime = createTurns();
	return {
		findRealm: (slug) => findRealmBySlug(db, slug),
		listRealms: (page) => listRealms(db, page),
		createRealm: (input, actor, maxCreated) => createRealm(db, input, actor, maxCreated),
		listMembers: (realmId, page) => listMembers(db, realmId, page),
		setMemberRoles: (realmId, userId, roleIds, actor) =>
			setMemberRoles(db, realmId, userId, roleIds, actor),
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
		updateUser: (realmId, userId, input, actor) =>
			updateUser(db, realmId, userId, input, actor),
		renameOwnAccount: async (userId, displayName, actor) => {
			const realm = await findRealmBySlug(db, SYSTEM_REALM);
			return (
				realm !== undefined &&
				(await renameSelf(db, realm.id, userId, displayName, actor)).ok
			);
		},
		setUserPassword: async (realmId, userId, password, actor) => {
			const settings = await findRealmSettings(db, realmId);
			const user = await getUser(db, realmId, userId);
			if (user === undefined || settings === undefined)
				return { ok: false, reason: 'not_found' };
			// SEC-AUTH-05: no work for who will be refused; asked again when the password is set.
			if (!(await mayChange(db, realmId, actor.adminId, 'manage_credentials', userId)))
				return setUserPassword(db, realmId, userId, null, actor);
			return oneAtATime([`realm ${realmId}`, `admin ${actor.adminId}`], async () => {
				const checked = await newPassword(password, realmSettings.parse(settings));
				return checked.ok
					? setUserPassword(db, realmId, userId, checked.hash, actor)
					: checked;
			});
		},
		removeUserFactors: (realmId, userId, actor) =>
			removeUserFactors(db, realmId, userId, actor),
		updateRealm: (realmId, slug, input, actor) => updateRealm(db, realmId, slug, input, actor),
		listRoles: (realmId, adminId, about) => listRoles(db, realmId, adminId, about),
		createRole: (realmId, input, actor) => createRole(db, realmId, input, actor),
		updateRole: (realmId, roleId, spec, actor) => updateRole(db, realmId, roleId, spec, actor),
		deleteRole: (realmId, roleId, actor) => deleteRole(db, realmId, roleId, actor),
		arrangeRoles: (realmId, places, movedId, actor) =>
			arrangeRoles(db, realmId, places, movedId, actor),
		setUserRoles: (realmId, userId, roleIds, actor) =>
			setUserRoles(db, realmId, userId, roleIds, actor),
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
