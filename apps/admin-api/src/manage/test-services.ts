// SPDX-License-Identifier: Apache-2.0
// Test helper: an in-memory AdminServices that records every call. Storage semantics are tested
// against PGlite in @vrata/db (test/admin-management.test.ts); this only drives the HTTP layer.

import type {
	AdminActor,
	AuditRecord,
	ClientSummary,
	MemberResult,
	PendingInvitation,
	RealmListItem,
	RealmMember,
	RoleLabel,
	RoleListItem,
	RoleResult,
	UserCommandResult,
	UserDetails,
} from '@vrata/db';
import { ROLE_PERMISSIONS } from '@vrata/contracts/admin';
import type { AdminServices } from './services.js';

export const REALM_ID = '0190a1b2-0000-7000-8000-000000000001';
const SYSTEM_ID = '0190a1b2-0000-7000-8000-000000000002';
const OTHER_ID = '0190a1b2-0000-7000-8000-000000000003';
export const USER_ID = '0190a1b2-0000-7000-8000-0000000000aa';
export const INVITATION_ID = '0190a1b2-0000-7000-8000-0000000000bb';
export const ROLE: RoleLabel = {
	id: '0190a1b2-0000-7000-8000-0000000000d1',
	name: 'Editor',
	color: '#3a7d5c',
	isOwner: false,
};
export const OWNER: RoleLabel = {
	id: '0190a1b2-0000-7000-8000-0000000000d0',
	name: 'Owner',
	color: null,
	isOwner: true,
};
/** The fake says that they stand as high as the caller. */
export const HIGHER_ID = '0190a1b2-0000-7000-8000-0000000000dd';
export const AVATAR_NAME = `${'a'.repeat(43)}.webp`;
/** The fake refuses to let them go. */
export const LAST_OWNER_ID = '0190a1b2-0000-7000-8000-0000000000cc';

export function fakeServices() {
	const calls: {
		readonly method: string;
		readonly actor?: AdminActor;
		readonly args: unknown[];
	}[] = [];
	const realms = new Map<string, RealmListItem>();
	const clients = new Map<string, ClientSummary>();
	const secrets = new Map<string, string>();
	const at = new Date('2026-12-16T10:00:00Z');
	const user: UserDetails = {
		id: USER_ID,
		email: 'ann@example.test',
		emailVerified: true,
		displayName: null,
		avatar: null,
		status: 'active',
		createdAt: at,
		lastLoginAt: null,
		hasPassword: true,
		mfa: false,
		roles: [],
	};
	const event: AuditRecord = {
		id: '7',
		occurredAt: at,
		actorType: 'admin',
		actorId: 'a',
		action: 'client.created',
		targetType: 'client',
		targetId: 'shop',
		ip: null,
		userAgent: null,
		requestId: 'r',
		outcome: 'success',
		details: {},
	};
	const record = (method: string, args: unknown[], actor?: AdminActor) => {
		calls.push({ method, args, ...(actor === undefined ? {} : { actor }) });
	};
	let counter = 0;
	const member: RealmMember = {
		userId: USER_ID,
		email: 'ann@example.test',
		displayName: null,
		avatar: null,
		roles: [ROLE],
		joinedAt: at,
	};
	const invitation: PendingInvitation = {
		id: INVITATION_ID,
		email: 'bob@example.test',
		role: ROLE,
		createdAt: at,
		expiresAt: new Date('2026-12-23T10:00:00Z'),
	};
	const listed: RoleListItem = {
		...ROLE,
		kind: 'role',
		parentId: null,
		position: 1,
		permissions: ['view_users'],
		members: 1,
		users: 0,
		below: true,
		grantable: true,
	};
	const commanded = (userId: string, revoked: number): UserCommandResult =>
		userId === USER_ID
			? { ok: true, revoked }
			: { ok: false, reason: userId === HIGHER_ID ? 'forbidden' : 'not_found' };
	const roleChanged = (roleId: string): RoleResult =>
		roleId === ROLE.id
			? { ok: true, id: roleId }
			: { ok: false, reason: roleId === OWNER.id ? 'forbidden' : 'not_found' };
	const changed = (userId: string): Promise<MemberResult> =>
		Promise.resolve(
			userId === LAST_OWNER_ID
				? { ok: false, reason: 'last_owner' }
				: userId === USER_ID
					? { ok: true }
					: { ok: false, reason: 'not_found' },
		);

	const services: AdminServices = {
		findRealm: (slug) =>
			Promise.resolve(
				slug === 'acme'
					? { id: REALM_ID }
					: slug === 'system'
						? { id: SYSTEM_ID }
						: slug === 'other'
							? { id: OTHER_ID }
							: undefined,
			),
		listRealms: (page) => {
			record('listRealms', [page]);
			const found = [...realms.values()].filter(
				({ slug }) => page.slug === undefined || slug === page.slug,
			);
			return Promise.resolve(found.slice(0, page.limit));
		},
		createRealm: (input, actor, maxCreated) => {
			record('createRealm', [input, maxCreated], actor);
			if (input.slug === 'one-too-many')
				return Promise.resolve({ ok: false, reason: 'too_many' });
			if (realms.has(input.slug)) return Promise.resolve({ ok: false, reason: 'slug_taken' });
			const realm = {
				slug: input.slug,
				displayName: input.displayName,
				avatar: null,
				createdAt: at,
				member: { permissions: ROLE_PERMISSIONS, roles: [OWNER] },
				settings: { locale: input.locale, registrationEnabled: input.registrationEnabled },
			};
			realms.set(input.slug, realm);
			return Promise.resolve({ ok: true, realm });
		},
		listClients: (realmId, page) => {
			record('listClients', [realmId, page]);
			return Promise.resolve([...clients.values()].slice(0, page.limit));
		},
		getClient: (_realmId, clientId) => Promise.resolve(clients.get(clientId)),
		createClient: (realmId, input, actor) => {
			record('createClient', [realmId, input], actor);
			if (realmId === SYSTEM_ID)
				return Promise.resolve({ ok: false, reason: 'system_realm' });
			if (clients.has(input.clientId))
				return Promise.resolve({ ok: false, reason: 'client_id_taken' });
			const client: ClientSummary = {
				clientId: input.clientId,
				name: input.name,
				verifyEmailUri: input.verifyEmailUri,
				resetPasswordUri: input.resetPasswordUri,
				avatar: null,
				createdAt: at,
				updatedAt: at,
			};
			clients.set(input.clientId, client);
			counter += 1;
			const secret = `secret-${String(counter)}`;
			secrets.set(input.clientId, secret);
			return Promise.resolve({ ok: true, client, secret });
		},
		updateClient: (realmId, clientId, change, actor) => {
			record('updateClient', [realmId, clientId, change], actor);
			const current = clients.get(clientId);
			if (realmId === SYSTEM_ID)
				return Promise.resolve({ ok: false, reason: 'system_realm' });
			if (current === undefined) return Promise.resolve({ ok: false, reason: 'not_found' });
			const client = {
				...current,
				name: change.name ?? current.name,
				verifyEmailUri: change.verifyEmailUri ?? current.verifyEmailUri,
				resetPasswordUri: change.resetPasswordUri ?? current.resetPasswordUri,
			};
			clients.set(clientId, client);
			return Promise.resolve({ ok: true, client });
		},
		rotateClientSecret: (realmId, clientId, actor) => {
			record('rotateClientSecret', [realmId, clientId], actor);
			if (realmId === SYSTEM_ID)
				return Promise.resolve({ ok: false, reason: 'system_realm' });
			if (!clients.has(clientId)) return Promise.resolve({ ok: false, reason: 'not_found' });
			counter += 1;
			return Promise.resolve({ ok: true, secret: `secret-${String(counter)}` });
		},
		searchUsers: (realmId, query) => {
			record('searchUsers', [realmId, query]);
			return Promise.resolve([user]);
		},
		getUser: (_realmId, userId) => Promise.resolve(userId === USER_ID ? user : undefined),
		getOwnAccount: (id) => Promise.resolve({ ...user, id }),
		setUserStatus: (realmId, userId, status, actor) => {
			record('setUserStatus', [realmId, userId, status], actor);
			return Promise.resolve(
				userId === USER_ID
					? { ok: true, revoked: status === 'disabled' ? 3 : 0 }
					: { ok: false, reason: 'not_found' },
			);
		},
		revokeUserSessions: (realmId, userId, actor) => {
			record('revokeUserSessions', [realmId, userId], actor);
			return Promise.resolve(
				userId === USER_ID ? { ok: true, revoked: 2 } : { ok: false, reason: 'not_found' },
			);
		},
		listMembers: (realmId, page) => {
			record('listMembers', [realmId, page]);
			return Promise.resolve([member]);
		},
		setMemberRoles: (realmId, userId, roleIds, actor) => {
			record('setMemberRoles', [realmId, userId, roleIds], actor);
			return changed(userId);
		},
		updateUser: (realmId, userId, input, actor) => {
			record('updateUser', [realmId, userId, input], actor);
			if (input.email === 'taken@example.test')
				return Promise.resolve({ ok: false, reason: 'email_taken' });
			return Promise.resolve(commanded(userId, 0));
		},
		renameOwnAccount: (userId, displayName, actor) => {
			record('renameOwnAccount', [userId, displayName], actor);
			return Promise.resolve(true);
		},
		setUserPassword: (realmId, userId, password, actor) => {
			// Not the password: nothing may record it.
			record('setUserPassword', [realmId, userId], actor);
			if (password === 'weak' || password === 'busy')
				return Promise.resolve({ ok: false, reason: password });
			return Promise.resolve(commanded(userId, 2));
		},
		removeUserFactors: (realmId, userId, actor) => {
			record('removeUserFactors', [realmId, userId], actor);
			return Promise.resolve(commanded(userId, 1));
		},
		updateRealm: (realmId, slug, input, actor) => {
			record('updateRealm', [realmId, slug, input], actor);
			return Promise.resolve(true);
		},
		listRoles: (realmId, adminId, about) => {
			record('listRoles', [realmId, adminId, about]);
			return Promise.resolve([listed]);
		},
		createRole: (realmId, input, actor) => {
			record('createRole', [realmId, input], actor);
			return Promise.resolve(
				input.name === 'Taken'
					? { ok: false, reason: 'name_taken' }
					: { ok: true, id: ROLE.id },
			);
		},
		updateRole: (realmId, roleId, spec, actor) => {
			record('updateRole', [realmId, roleId, spec], actor);
			return Promise.resolve(roleChanged(roleId));
		},
		deleteRole: (realmId, roleId, actor) => {
			record('deleteRole', [realmId, roleId], actor);
			return Promise.resolve(roleChanged(roleId));
		},
		arrangeRoles: (realmId, places, movedId, actor) => {
			record('arrangeRoles', [realmId, places, movedId], actor);
			return Promise.resolve(
				places.length === 1 ? { ok: true, id: movedId } : { ok: false, reason: 'invalid' },
			);
		},
		setUserRoles: (realmId, userId, roleIds, actor) => {
			record('setUserRoles', [realmId, userId, roleIds], actor);
			const result = commanded(userId, 0);
			return Promise.resolve(result.ok ? { ok: true } : result);
		},
		removeMember: (realmId, userId, actor) => {
			record('removeMember', [realmId, userId], actor);
			return changed(userId);
		},
		listInvitations: (realmId) => {
			record('listInvitations', [realmId]);
			return Promise.resolve([invitation]);
		},
		createInvitation: (realmId, input, actor) => {
			record('createInvitation', [realmId, input], actor);
			if (input.email === 'member@example.test')
				return Promise.resolve({ ok: false, reason: 'already_member' });
			if (input.email === 'many@example.test')
				return Promise.resolve({ ok: false, reason: 'limit' });
			if (input.email === 'late@example.test')
				return Promise.resolve({ ok: false, reason: 'forbidden' });
			return Promise.resolve({
				ok: true,
				invitation: { ...invitation, email: input.email },
			});
		},
		withdrawInvitation: (realmId, invitationId, actor) => {
			record('withdrawInvitation', [realmId, invitationId], actor);
			return Promise.resolve(
				invitationId === INVITATION_ID ? { ok: true } : { ok: false, reason: 'not_found' },
			);
		},
		listInvitationsFor: (userId) => {
			record('listInvitationsFor', [userId]);
			return Promise.resolve([
				{
					id: INVITATION_ID,
					realm: 'acme',
					displayName: 'Acme',
					role: ROLE,
					invitedBy: 'ann@example.test',
					expiresAt: invitation.expiresAt,
				},
			]);
		},
		answerInvitation: (invitationId, answer, actor) => {
			record('answerInvitation', [invitationId, answer], actor);
			return Promise.resolve(
				invitationId === INVITATION_ID ? { ok: true, realm: 'acme' } : { ok: false },
			);
		},
		changeAvatar: (realmId, owner, picture, actor) => {
			record('changeAvatar', [realmId, owner, picture], actor);
			if (picture?.length === 1)
				return Promise.resolve({ ok: false, reason: 'not_a_picture' });
			if (realmId === SYSTEM_ID && owner.type === 'client')
				return Promise.resolve({ ok: false, reason: 'system_realm' });
			if (owner.type === 'client' && !clients.has(owner.id))
				return Promise.resolve({ ok: false, reason: 'not_found' });
			return Promise.resolve({ ok: true, name: picture === null ? null : AVATAR_NAME });
		},
		readAvatar: (_realmId, name) =>
			Promise.resolve(
				name === AVATAR_NAME
					? { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/webp' }
					: undefined,
			),
		queryAudit: (realmId, query) => {
			record('queryAudit', [realmId, query]);
			return Promise.resolve([event, { ...event, id: '6' }].slice(0, query.limit));
		},
	};
	return { services, calls, secrets };
}
