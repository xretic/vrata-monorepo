// SPDX-License-Identifier: Apache-2.0
// Sample data for `pnpm dev`: an admin-api in memory with the same answers and errors as the
// real one. It restarts with the server.
import 'server-only';

import { ROLE_PERMISSIONS } from '@vrata/contracts/admin';
import type {
	auditEventResponse,
	ClientResponse,
	InvitationResponse,
	MemberResponse,
	RoleLabel,
	RoleResponse,
	userDetailsResponse,
	userResponse,
} from '@vrata/contracts/admin';
import type { z } from 'zod';
import {
	AdminApiError,
	type AdminApi,
	type Administrator,
	type Page,
	type Realm,
} from './admin-api';

type User = z.infer<typeof userDetailsResponse>;
type AuditEvent = z.infer<typeof auditEventResponse>;

interface Store {
	clients: ClientResponse[];
	users: User[];
	audit: AuditEvent[];
	members: MemberResponse[];
	invitations: InvitationResponse[];
	/** In the order of the tree. */
	roles: RoleResponse[];
}

const OWNER_ROLE: RoleLabel = {
	id: '0192e0aa-0000-7e55-8d11-0c9a7be21f00',
	name: 'Owner',
	color: null,
	isOwner: true,
};
const VIEWER_ROLE: RoleLabel = {
	id: '0192e0aa-0000-7e55-8d11-0c9a7be21f05',
	name: 'Viewer',
	color: '#1f4b8f',
	isOwner: false,
};

function role(
	label: RoleLabel,
	permissions: readonly string[],
	more: Partial<RoleResponse> = {},
): RoleResponse {
	return {
		...label,
		kind: 'role',
		parentId: null,
		permissions: [...permissions],
		members: 0,
		users: 0,
		below: true,
		grantable: true,
		...more,
	};
}

/** Enough to try the order: a role inside another one, and a group. */
function seedRoles(): RoleResponse[] {
	const id = (end: string) => `0192e0aa-0000-7e55-8d11-0c9a7be21f${end}`;
	const label = (end: string, name: string, color: string | null): RoleLabel => ({
		id: id(end),
		name,
		color,
		isOwner: false,
	});
	return [
		role(OWNER_ROLE, [], { members: 1 }),
		role(label('01', 'Administrator', '#14533f'), [
			'view_users',
			'view_audit',
			'manage_applications',
			'manage_users',
			'manage_credentials',
		]),
		role(label('02', 'Support', null), [], { kind: 'group', grantable: false }),
		role(label('03', 'Lead', '#7a4a00'), ['manage_users'], { parentId: id('02') }),
		role(label('04', 'Agent', '#d9a441'), ['view_users'], { parentId: id('03') }),
		role(VIEWER_ROLE, ['view_users', 'view_audit'], { members: 1 }),
	];
}

const PROFILE = { avatar: null, locale: 'en', registrationEnabled: true } as const;

const ADMIN_ID = '0192e0aa-31c7-7e55-8d11-0c9a7be21f01';
const ADMIN: User = {
	id: ADMIN_ID,
	email: 'olena@example.test',
	emailVerified: true,
	displayName: 'Olena Admin',
	avatar: null,
	roles: [],
	status: 'active',
	createdAt: '2026-10-01T08:00:00.000Z',
	lastLoginAt: '2026-12-19T18:00:00.000Z',
	hasPassword: true,
	mfa: true,
};
const ALICE_ID = '0193a1c4-7b2e-7c10-9f3a-5d2e8b6a4c01';
const BOHDAN_ID = '0192f0aa-31c7-7e55-8d11-0c9a7be21f42';

function client(clientId: string, name: string, site: string): ClientResponse {
	const at = '2026-12-02T09:00:00.000Z';
	return {
		clientId,
		name,
		verifyEmailUri: `${site}/account/verify-email`,
		resetPasswordUri: `${site}/account/reset-password`,
		avatar: null,
		createdAt: at,
		updatedAt: at,
	};
}

function user(
	id: string,
	displayName: string | null,
	email: string,
	createdAt: string,
	lastLoginAt: string | null,
	mfa: boolean,
	status: User['status'] = 'active',
): User {
	const emailVerified = lastLoginAt !== null;
	return {
		id,
		email,
		emailVerified,
		displayName,
		avatar: null,
		roles: [],
		status,
		createdAt,
		lastLoginAt,
		hasPassword: true,
		mfa,
	};
}

type EventSeed = readonly [
	at: string,
	action: string,
	actor: string | null,
	target: string,
	outcome?: AuditEvent['outcome'],
	details?: object,
];

const EVENTS: readonly EventSeed[] = [
	['2026-10-14T08:10:00Z', 'user.registered', BOHDAN_ID, BOHDAN_ID],
	['2026-12-02T14:21:00Z', 'user.email_verified', ALICE_ID, ALICE_ID],
	['2026-12-11T09:12:00Z', 'user.password_reset', ALICE_ID, ALICE_ID],
	['2026-12-01T10:02:00Z', 'user.disabled', ADMIN_ID, BOHDAN_ID],
	['2026-12-18T15:30:00Z', 'client.created', ADMIN_ID, 'warehouse'],
	['2026-12-18T15:47:00Z', 'client.secret_rotated', ADMIN_ID, 'warehouse'],
	['2026-12-19T18:03:00Z', 'user.login', null, ALICE_ID, 'failure', { reason: 'wrong_password' }],
	['2026-12-19T18:04:00Z', 'user.login', ALICE_ID, ALICE_ID],
	[
		'2026-12-19T18:12:00Z',
		'token.reuse_detected',
		null,
		ALICE_ID,
		'failure',
		{ clientId: 'mobile' },
	],
	['2026-12-19T18:21:00Z', 'client.updated', ADMIN_ID, 'partner-reports'],
];

function seed(): Store {
	const store: Store = {
		clients: [
			client('customer-portal', 'Customer portal', 'https://my.example.com'),
			client('demo-rp', 'Demo app', 'https://demo.example.com'),
			client('partner-reports', 'Partner reports', 'https://reports.example.org'),
			client('warehouse', 'Warehouse', 'https://warehouse.example.com'),
		],
		users: [
			user(
				ALICE_ID,
				'Alice Novak',
				'alice@example.test',
				'2026-12-02T14:05:00Z',
				'2026-12-19T18:04:00Z',
				true,
			),
			user(
				BOHDAN_ID,
				'Bohdan Kravets',
				'bohdan@example.test',
				'2026-10-14T08:10:00Z',
				'2026-11-30T11:20:00Z',
				false,
				'disabled',
			),
			user(
				'0193c7d2-90ab-7b3c-a4d8-71ee05b3c9d7',
				'Eva Dvořáková',
				'eva.dvorakova@example.test',
				'2026-12-18T16:40:00Z',
				null,
				false,
			),
			user(
				'0193b0e8-12fd-7a06-b7c2-3f4411d08a9e',
				null,
				'maxim.konstantinopolsky@example.test',
				'2026-12-05T07:30:00Z',
				'2026-12-17T08:55:00Z',
				true,
			),
		],
		audit: [],
		members: [
			{
				userId: ADMIN_ID,
				email: ADMIN.email,
				displayName: ADMIN.displayName,
				avatar: null,
				roles: [OWNER_ROLE],
				joinedAt: ADMIN.createdAt,
			},
			{
				userId: '0193c7d2-90ab-7b3c-a4d8-71ee05b3c9e1',
				email: 'petr@example.test',
				displayName: null,
				avatar: null,
				roles: [VIEWER_ROLE],
				joinedAt: '2026-12-10T09:00:00.000Z',
			},
		],
		invitations: [],
		roles: seedRoles(),
	};
	for (const event of EVENTS.toSorted(([a], [b]) => a.localeCompare(b))) record(store, ...event);
	return store;
}

function record(
	store: Store,
	at: string,
	action: string,
	actorId: string | null,
	targetId: string,
	outcome: AuditEvent['outcome'] = 'success',
	details: object = {},
): void {
	store.audit.unshift({
		id: String(8_832 + store.audit.length),
		occurredAt: at,
		actorType: actorId === null ? 'anonymous' : actorId === ADMIN_ID ? 'admin' : 'user',
		actorId,
		action,
		targetType: action.startsWith('client.') ? 'client' : 'user',
		targetId,
		ip: actorId === ADMIN_ID ? '198.51.100.7' : '203.0.113.24',
		userAgent: 'Mozilla/5.0 (sample)',
		requestId: `0193c9f2-0000-7d10-8a5e-${String(store.audit.length).padStart(12, '0')}`,
		outcome,
		details,
	});
}

/** Cuts one page out of a sorted list, like the keyset pagination of admin-api. */
function page<T>(items: readonly T[], limit: number, cursor: (item: T) => string): Page<T> {
	const last = items[limit - 1];
	return {
		items: items.slice(0, limit),
		next: items.length > limit && last !== undefined ? cursor(last) : null,
	};
}

function found<T>(item: T | undefined): T {
	if (item === undefined) throw new AdminApiError('not_found');
	return item;
}

// Survives hot reload, which evaluates this module again.
const holder = globalThis as typeof globalThis & { vrataDemo?: Map<string, Store> };
const stores = (holder.vrataDemo ??= new Map([
	['default', seed()],
	[
		'system',
		{
			clients: [
				{
					...client('console', 'Vrata Console', ''),
					verifyEmailUri: null,
					resetPasswordUri: null,
				},
			],
			users: [ADMIN],
			audit: [],
			members: [],
			invitations: [],
			roles: [],
		},
	],
]));
const realms: Realm[] = [
	{
		slug: 'default',
		displayName: 'Example Shop',
		createdAt: '2026-10-01T08:00:00.000Z',
		...PROFILE,
		roles: [OWNER_ROLE],
		permissions: ['read', ...ROLE_PERMISSIONS],
		rolePermissions: [...ROLE_PERMISSIONS],
	},
	{
		slug: 'system',
		displayName: 'Vrata administration',
		createdAt: '2026-10-01T08:00:00.000Z',
		...PROFILE,
		roles: null,
		permissions: ['read', 'view_users', 'view_audit', 'manage_admins', 'manage_users'],
		rolePermissions: [],
	},
];
const open = (realm: string): Store => found(stores.get(realm));

const SAMPLE_SECRET = 'example-secret-shown-once';

const now = () => new Date().toISOString();

/** What is left out of a change stays as it was. */
const changed = <T extends object>(
	before: T,
	change: { readonly [Key in keyof T]?: T[Key] | undefined },
): T => ({
	...before,
	...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)),
});

const withPermissions = (
	held: readonly string[],
	grant: readonly string[],
	revoke: readonly string[],
): string[] => [...new Set([...held, ...grant])].filter((one) => !revoke.includes(one));

/** admin-api answers asynchronously and refuses by rejecting; so does this. */
const answer = <T>(work: () => T): Promise<T> =>
	new Promise((resolve) => {
		resolve(work());
	});

/** Like admin-api: the `system` realm has no application but the console, which nobody changes here. */
function site(realm: string): Store {
	if (realm === 'system') throw new AdminApiError('conflict');
	return open(realm);
}

/** Refuses to leave an organization without an owner, like admin-api. */
function changeMember(realm: string, userId: string, roleIds: readonly string[] | undefined) {
	const store = open(realm);
	const before = found(store.members.find((member) => member.userId === userId));
	const others = store.members.filter((member) => member !== before);
	const isOwner = ({ id }: RoleLabel) => id === OWNER_ROLE.id;
	if (
		!(roleIds ?? []).includes(OWNER_ROLE.id) &&
		!others.some((member) => member.roles.some(isOwner))
	)
		throw new AdminApiError('conflict');
	store.members =
		roleIds === undefined
			? others
			: store.members.map((member) =>
					member === before ? { ...before, roles: labels(store, roleIds) } : member,
				);
	return { result: 'done' as const };
}

const labels = (store: Store, ids: readonly string[]): RoleLabel[] =>
	store.roles
		.filter(({ id }) => ids.includes(id))
		.map(({ id, name, color, isOwner }) => ({ id, name, color, isOwner }));

function changeUser(realm: string, userId: string, change: Partial<User>, action: string): User {
	const store = open(realm);
	const before = found(store.users.find((item) => item.id === userId));
	const after = { ...before, ...change };
	store.users = store.users.map((item) => (item === before ? after : item));
	record(store, now(), action, ADMIN_ID, userId);
	return after;
}

/** Everything that was given to somebody shows a new name or colour too. */
function refreshLabels(store: Store): void {
	const again = (held: readonly RoleLabel[]) =>
		labels(
			store,
			held.map(({ id }) => id),
		);
	store.members = store.members.map((one) => ({ ...one, roles: again(one.roles) }));
	store.users = store.users.map((one) => ({ ...one, roles: again(one.roles) }));
}

const pictures = new Map<string, string>();

const me = (): Administrator => ({
	subject: ADMIN_ID,
	mfa: true,
	role: 'owner',
	canCreateRealms: true,
	account: found(open('system').users[0]),
});

const api: AdminApi = {
	me: () => answer(me),
	updateMe: ({ displayName }) =>
		answer(() => {
			changeUser('system', ADMIN_ID, { displayName }, 'user.updated');
			return me();
		}),
	setAvatar: (owner, image) =>
		answer(() => {
			const realm = owner.type === 'me' ? 'system' : owner.realm;
			const name = `${crypto.randomUUID().replaceAll('-', '')}aaaaaaaaaaa.webp`;
			const avatar = image === null ? null : `${realm}/${name}`;
			if (image !== null) pictures.set(name, image);
			const store = open(realm);
			if (owner.type === 'realm')
				realms.splice(
					0,
					realms.length,
					...realms.map((one) => (one.slug === realm ? { ...one, avatar } : one)),
				);
			else if (owner.type === 'client')
				store.clients = store.clients.map((one) =>
					one.clientId === owner.id ? { ...one, avatar } : one,
				);
			else
				changeUser(
					realm,
					owner.type === 'me' ? ADMIN_ID : owner.id,
					{ avatar },
					'user.avatar_changed',
				);
			return { avatar };
		}),
	readAvatar: (_owner, name) =>
		answer(() => ({
			bytes: new Uint8Array(Buffer.from(found(pictures.get(name)), 'base64')).buffer,
			type: 'image/webp',
		})),
	updateRealm: (slug, input) =>
		answer(() => {
			const index = realms.findIndex((one) => one.slug === slug);
			const after = changed(found(realms[index]), input);
			realms[index] = after;
			return after;
		}),
	listRoles: (realm) => answer(() => ({ items: open(realm).roles, next: null })),
	createRole: (realm, { kind, ...spec }) =>
		answer(() => {
			const store = open(realm);
			const id = crypto.randomUUID();
			const created = role(
				{ id, isOwner: false, name: spec.name, color: spec.color },
				spec.permissions,
				{
					kind,
					grantable: kind === 'role',
				},
			);
			store.roles = [...store.roles, created];
			return { id };
		}),
	updateRole: (realm, roleId, { name, color, grant = [], revoke = [] }) =>
		answer(() => {
			const store = open(realm);
			if (store.roles.some((one) => one.id !== roleId && one.name === name))
				throw new AdminApiError('conflict');
			store.roles = store.roles.map((one) =>
				one.id === roleId
					? changed(one, {
							name,
							color,
							permissions: withPermissions(one.permissions, grant, revoke),
						})
					: one,
			);
			refreshLabels(store);
			return { id: roleId };
		}),
	deleteRole: (realm, roleId) =>
		answer(() => {
			const store = open(realm);
			const gone = found(store.roles.find(({ id }) => id === roleId));
			store.roles = store.roles
				.filter((one) => one !== gone)
				.map((one) =>
					one.parentId === roleId ? { ...one, parentId: gone.parentId } : one,
				);
			refreshLabels(store);
			return { id: roleId };
		}),
	arrangeRoles: (realm, { moved, roles }) =>
		answer(() => {
			const store = open(realm);
			store.roles = roles.map(({ id, parentId }) => ({
				...found(store.roles.find((one) => one.id === id)),
				parentId,
			}));
			return { id: moved };
		}),
	listRealms: () => answer(() => ({ items: realms, next: null })),
	getRealm: (realm) =>
		answer(() => {
			const found = realms.find(({ slug }) => slug === realm);
			if (found === undefined) throw new AdminApiError('not_found');
			return found;
		}),
	createRealm: ({ slug, displayName, locale, registrationEnabled }) =>
		answer(() => {
			if (stores.has(slug)) throw new AdminApiError('conflict');
			const { members } = seed();
			stores.set(slug, {
				clients: [],
				users: [],
				audit: [],
				members: members.slice(0, 1),
				invitations: [],
				roles: seedRoles().filter(({ id }) => id === OWNER_ROLE.id),
			});
			const created: Realm = {
				slug,
				displayName,
				createdAt: now(),
				avatar: null,
				locale,
				registrationEnabled,
				roles: [OWNER_ROLE],
				permissions: ['read', ...ROLE_PERMISSIONS],
				rolePermissions: [...ROLE_PERMISSIONS],
			};
			realms.push(created);
			return created;
		}),
	listMembers: (realm) => answer(() => ({ items: open(realm).members, next: null })),
	setMemberRoles: (realm, userId, roles) => answer(() => changeMember(realm, userId, roles)),
	removeMember: (realm, userId) => answer(() => changeMember(realm, userId, undefined)),
	leaveRealm: (realm) => answer(() => changeMember(realm, ADMIN_ID, undefined)),
	listInvitations: (realm) => answer(() => ({ items: open(realm).invitations, next: null })),
	createInvitation: (realm, { email, role: roleId }) =>
		answer(() => {
			const store = open(realm);
			if (store.members.some((member) => member.email === email))
				throw new AdminApiError('conflict');
			const created: InvitationResponse = {
				id: crypto.randomUUID(),
				email,
				role: found(labels(store, [roleId])[0]),
				createdAt: now(),
				expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
			};
			store.invitations = [
				...store.invitations.filter((one) => one.email !== email),
				created,
			];
			return created;
		}),
	withdrawInvitation: (realm, invitationId) =>
		answer(() => {
			const store = open(realm);
			const gone = found(store.invitations.find(({ id }) => id === invitationId));
			store.invitations = store.invitations.filter((one) => one !== gone);
			return { result: 'done' as const };
		}),
	listReceivedInvitations: () => answer(() => ({ items: [], next: null })),
	answerInvitation: () => Promise.reject(new AdminApiError('not_found')),
	listClients: (realm) => answer(() => ({ items: open(realm).clients, next: null })),
	getClient: (realm, clientId) =>
		answer(() => found(open(realm).clients.find((item) => item.clientId === clientId))),
	createClient: (realm, input) =>
		answer(() => {
			const store = site(realm);
			if (store.clients.some((item) => item.clientId === input.clientId)) {
				throw new AdminApiError('conflict');
			}
			const created: ClientResponse = {
				...input,
				avatar: null,
				createdAt: now(),
				updatedAt: now(),
			};
			store.clients = [...store.clients, created].sort((a, b) =>
				a.clientId < b.clientId ? -1 : 1,
			);
			record(store, now(), 'client.created', ADMIN_ID, input.clientId);
			return { client: created, clientSecret: SAMPLE_SECRET };
		}),
	updateClient: (realm, clientId, input) =>
		answer(() => {
			const store = site(realm);
			const before = found(store.clients.find((item) => item.clientId === clientId));
			const after = changed(before, { ...input, updatedAt: now() });
			store.clients = store.clients.map((item) => (item === before ? after : item));
			record(store, now(), 'client.updated', ADMIN_ID, clientId);
			return after;
		}),
	rotateSecret: (realm, clientId) =>
		answer(() => {
			const store = site(realm);
			found(store.clients.find((item) => item.clientId === clientId));
			record(store, now(), 'client.secret_rotated', ADMIN_ID, clientId);
			return { clientSecret: SAMPLE_SECRET };
		}),
	searchUsers: (realm, { email = '', after, limit }) =>
		answer(() => {
			const prefix = email.toLowerCase();
			const items: z.infer<typeof userResponse>[] = open(realm)
				.users.filter((item) => item.email.startsWith(prefix))
				.map(
					({
						id,
						email: address,
						emailVerified,
						displayName,
						avatar,
						status,
						createdAt,
						lastLoginAt,
					}) => ({
						id,
						email: address,
						emailVerified,
						displayName,
						avatar,
						status,
						createdAt,
						lastLoginAt,
					}),
				);
			const start =
				after === undefined ? 0 : items.findIndex((item) => item.id === after) + 1;
			return page(items.slice(start), limit, (item) => item.id);
		}),
	getUser: (realm, userId) =>
		answer(() => found(open(realm).users.find((item) => item.id === userId))),
	updateUser: (realm, userId, input) =>
		answer(() => {
			const { displayName, email, emailVerified } = input;
			const address =
				email === undefined || emailVerified === undefined ? {} : { email, emailVerified };
			return changeUser(realm, userId, { displayName, ...address }, 'user.updated');
		}),
	setUserPassword: (realm, userId, password) =>
		answer(() => {
			if (password.length < 15) throw new AdminApiError('weak_password');
			changeUser(realm, userId, { hasPassword: true }, 'user.password_set');
			return { revoked: 2 };
		}),
	removeUserFactors: (realm, userId) =>
		answer(() => {
			changeUser(realm, userId, { mfa: false }, 'user.mfa_removed');
			return { revoked: 2 };
		}),
	setUserRoles: (realm, userId, roles) =>
		answer(() => {
			const given = labels(open(realm), roles);
			changeUser(realm, userId, { roles: given }, 'user.roles_changed');
			return { result: 'done' as const };
		}),
	commandUser: (realm, userId, command) =>
		answer(() => {
			const store = open(realm);
			const before = found(store.users.find((item) => item.id === userId));
			const status =
				command === 'disable'
					? 'disabled'
					: command === 'enable'
						? 'active'
						: before.status;
			store.users = store.users.map((item) => (item === before ? { ...item, status } : item));
			const action = {
				disable: 'user.disabled',
				enable: 'user.enabled',
				'revoke-sessions': 'user.sessions_revoked',
			};
			record(store, now(), action[command], ADMIN_ID, userId);
			return { revoked: command === 'enable' ? 0 : 2 };
		}),
	queryAudit: (realm, { limit, before, action, targetType, targetId, actorId }) =>
		answer(() =>
			page(
				open(realm).audit.filter(
					(event) =>
						(before === undefined || Number(event.id) < Number(before)) &&
						(action === undefined || event.action === action) &&
						(targetType === undefined || event.targetType === targetType) &&
						(targetId === undefined || event.targetId === targetId) &&
						(actorId === undefined || event.actorId === actorId),
				),
				limit,
				(event) => event.id,
			),
		),
};

export function demoAdminApi(): AdminApi {
	return api;
}
