// SPDX-License-Identifier: Apache-2.0
// Sample data for `pnpm dev`: an admin-api in memory with the same answers and errors as the
// real one. It restarts with the server.
import 'server-only';

import type {
	auditEventResponse,
	ClientResponse,
	InvitationResponse,
	MemberResponse,
	userDetailsResponse,
	userResponse,
} from '@vrata/contracts/admin';
import type { z } from 'zod';
import { AdminApiError, type AdminApi, type Page, type Realm } from './admin-api';

type User = z.infer<typeof userDetailsResponse>;
type AuditEvent = z.infer<typeof auditEventResponse>;

interface Store {
	clients: ClientResponse[];
	users: User[];
	audit: AuditEvent[];
	members: MemberResponse[];
	invitations: InvitationResponse[];
}

const ADMIN_ID = '0192e0aa-31c7-7e55-8d11-0c9a7be21f01';
const ADMIN: User = {
	id: ADMIN_ID,
	email: 'olena@example.test',
	emailVerified: true,
	displayName: 'Olena Admin',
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
				role: 'owner',
				joinedAt: ADMIN.createdAt,
			},
			{
				userId: '0193c7d2-90ab-7b3c-a4d8-71ee05b3c9e1',
				email: 'petr@example.test',
				displayName: null,
				role: 'viewer',
				joinedAt: '2026-12-10T09:00:00.000Z',
			},
		],
		invitations: [],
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
		},
	],
]));
const realms: Realm[] = [
	{
		slug: 'default',
		displayName: 'Example Shop',
		createdAt: '2026-10-01T08:00:00.000Z',
		role: 'owner',
		permissions: ['read', 'write', 'manage_members'],
	},
	{
		slug: 'system',
		displayName: 'Vrata administration',
		createdAt: '2026-10-01T08:00:00.000Z',
		role: null,
		permissions: ['read', 'write'],
	},
];
const open = (realm: string): Store => found(stores.get(realm));

const SAMPLE_SECRET = 'example-secret-shown-once';

const now = () => new Date().toISOString();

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
function changeMember(realm: string, userId: string, role: MemberResponse['role'] | undefined) {
	const store = open(realm);
	const before = found(store.members.find((member) => member.userId === userId));
	const others = store.members.filter((member) => member !== before);
	if (role !== 'owner' && !others.some((member) => member.role === 'owner'))
		throw new AdminApiError('conflict');
	store.members =
		role === undefined
			? others
			: store.members.map((member) => (member === before ? { ...before, role } : member));
	return { result: 'done' as const };
}

const api: AdminApi = {
	me: () =>
		answer(() => ({
			subject: ADMIN_ID,
			mfa: true,
			role: 'owner' as const,
			canCreateRealms: true,
			account: ADMIN,
		})),
	listRealms: () => answer(() => ({ items: realms, next: null })),
	getRealm: (realm) =>
		answer(() => {
			const found = realms.find(({ slug }) => slug === realm);
			if (found === undefined) throw new AdminApiError('not_found');
			return found;
		}),
	createRealm: ({ slug, displayName }) =>
		answer(() => {
			if (stores.has(slug)) throw new AdminApiError('conflict');
			const { members } = seed();
			stores.set(slug, {
				clients: [],
				users: [],
				audit: [],
				members: members.slice(0, 1),
				invitations: [],
			});
			const created: Realm = {
				slug,
				displayName,
				createdAt: now(),
				role: 'owner',
				permissions: ['read', 'write', 'manage_members'],
			};
			realms.push(created);
			return created;
		}),
	listMembers: (realm) => answer(() => ({ items: open(realm).members, next: null })),
	setMemberRole: (realm, userId, role) => answer(() => changeMember(realm, userId, role)),
	removeMember: (realm, userId) => answer(() => changeMember(realm, userId, undefined)),
	leaveRealm: (realm) => answer(() => changeMember(realm, ADMIN_ID, undefined)),
	listInvitations: (realm) => answer(() => ({ items: open(realm).invitations, next: null })),
	createInvitation: (realm, { email, role }) =>
		answer(() => {
			const store = open(realm);
			if (store.members.some((member) => member.email === email))
				throw new AdminApiError('conflict');
			const created: InvitationResponse = {
				id: crypto.randomUUID(),
				email,
				role,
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
			const created: ClientResponse = { ...input, createdAt: now(), updatedAt: now() };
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
			const after: ClientResponse = { ...before, ...input, updatedAt: now() };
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
						status,
						createdAt,
						lastLoginAt,
					}) => ({
						id,
						email: address,
						emailVerified,
						displayName,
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
