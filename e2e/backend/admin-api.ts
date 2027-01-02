// SPDX-License-Identifier: Apache-2.0
// Stand-in for apps/admin-api: the same contracts and the same checks of the access token
// (signature, issuer, audience, role, second factor for writes), with data in memory.
import { createServer, type Server } from 'node:http';
import {
	auditQuery,
	clientCreateRequest,
	clientUpdateRequest,
	invitationCreateRequest,
	avatarUploadRequest,
	ownProfileRequest,
	pageQuery,
	realmCreateRequest,
	realmUpdateRequest,
	roleCreateRequest,
	roleOrderRequest,
	rolesUpdateRequest,
	roleUpdateRequest,
	ROLE_PERMISSIONS,
	userPasswordRequest,
	userSearchQuery,
	userUpdateRequest,
	type ClientResponse,
} from '@vrata/contracts/admin';
import { base64url, createRemoteJWKSet, jwtVerify } from 'jose';
import { mail, people, type Person } from './directory.ts';
import { readJson, send } from './http.ts';
import {
	isBelow,
	isGrantable,
	labelsOf,
	ownerRole,
	replaceRoles,
	rolesOf,
	standingOf,
	treeOf,
} from './roles.ts';
import { createAvatars, type ObjectStore } from '@vrata/storage';
import { CONSOLE_CLIENT, SAMPLE_CLIENTS, SAMPLE_EVENTS, SAMPLE_PEOPLE } from './samples.ts';
import { ORIGINS, PORTS, REALM_NAMES, REALMS } from './settings.ts';

const ISSUER = `${ORIGINS.auth}/realms/system`;
const keys = createRemoteJWKSet(
	new URL(
		`http://127.0.0.1:${String(PORTS.idpPublic)}/realms/system/protocol/openid-connect/certs`,
	),
);

class Refused extends Error {
	readonly status: number;
	readonly code: string;
	constructor(status: number, code: string) {
		super(code);
		this.status = status;
		this.code = code;
	}
}

const now = () => new Date().toISOString();
const newSecret = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const clients = new Map<string, Map<string, ClientResponse>>(
	REALMS.map((realm) => [realm, new Map<string, ClientResponse>()]),
);
for (const client of SAMPLE_CLIENTS) clients.get('default')?.set(client.clientId, client);
clients.get('system')?.set(CONSOLE_CLIENT.clientId, CONSOLE_CLIENT);

const createdAt = '2026-10-01T08:00:00.000Z';
interface Realm {
	readonly slug: string;
	readonly createdAt: string;
	displayName: string;
	avatar: string | null;
	locale: 'en' | (string & {});
	registrationEnabled: boolean;
}
const realms: Realm[] = REALMS.map((slug) => ({
	slug,
	displayName: REALM_NAMES[slug],
	createdAt,
	avatar: null,
	locale: 'en',
	registrationEnabled: true,
}));

const files = new Map<string, Uint8Array>();
const store: ObjectStore = {
	put: (key, bytes) => Promise.resolve(void files.set(key, bytes)),
	get: (key) => Promise.resolve(files.get(key)),
	delete: (key) => Promise.resolve(void files.delete(key)),
	close: () => Promise.resolve(),
};
/** The pictures of every realm together: nothing here depends on which one it is. */
const PICTURES = crypto.randomUUID();
const avatars = createAvatars(store);
const readPicture = (name: string) => avatars.read(PICTURES, name);
interface Member {
	readonly realm: string;
	readonly person: Person;
	roles: readonly string[];
}
interface Invitation {
	readonly id: string;
	readonly realm: string;
	readonly email: string;
	readonly role: string;
	readonly invitedBy: string;
	readonly createdAt: string;
	readonly expiresAt: string;
}
let members: Member[] = [];
let invitations: Invitation[] = [];

/** What is left out of a change stays as it was. */
const changed = <T extends object>(
	before: T,
	change: { readonly [Key in keyof T]?: T[Key] | undefined },
): T => ({
	...before,
	...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)),
});

const memberOf = (person: Person, realm?: string) =>
	members.find((one) => one.realm === realm && one.person === person);
const standing = (person: Person, realm: string) =>
	standingOf(realm, memberOf(person, realm)?.roles ?? [], person.role === 'admin');

/** As an operator, or as a member of this organization (ADR-0024, ADR-0026). */
function permissionsOf(person: Person, realm?: string): readonly string[] {
	const operator =
		person.role === undefined
			? []
			: [
					...['read', 'view_users', 'view_audit'],
					...(person.role === 'admin'
						? ROLE_PERMISSIONS.filter(
								(one) => one !== 'manage_members' && one !== 'manage_roles',
							)
						: []),
				];
	const member = memberOf(person, realm);
	const own =
		member === undefined || realm === undefined
			? []
			: ['read', ...standingOf(realm, member.roles, false).permissions];
	return [...new Set([...operator, ...own])];
}
const realmBody = (realm: Realm, person: Person) => {
	const member = memberOf(person, realm.slug);
	return {
		...realm,
		roles: member === undefined ? null : labelsOf(realm.slug, member.roles),
		permissions: permissionsOf(person, realm.slug),
		rolePermissions:
			person.role === 'admin'
				? ROLE_PERMISSIONS
				: [...standing(person, realm.slug).permissions],
	};
};
const accountBody = (one: Person) => ({
	...userBody(one),
	hasPassword: one.password !== undefined,
	mfa: one.totp !== undefined,
	roles: one.realm === 'system' ? [] : labelsOf(one.realm, one.roles),
});

function changeMember(realm: string, admin: Person, userId: string, roles?: readonly string[]) {
	const before = members.find((one) => one.realm === realm && one.person.id === userId);
	if (before === undefined) throw new Refused(404, 'not_found');
	const own = standing(admin, realm);
	const leaving = before.person === admin && roles === undefined;
	const added = (roles ?? []).filter((id) => !before.roles.includes(id));
	if (
		!leaving &&
		(!isBelow(realm, own, before.person === admin ? [] : before.roles) ||
			!added.every((id) => isGrantable(realm, own, id)))
	)
		throw new Refused(403, 'forbidden');
	const owner = ownerRole(realm);
	const owners = members.filter((one) => one.realm === realm && one.roles.includes(owner));
	if (roles?.includes(owner) !== true && owners.length === 1 && owners[0] === before)
		throw new Refused(409, 'conflict');
	if (roles === undefined) members = members.filter((one) => one !== before);
	else before.roles = roles;
	return { result: 'done' };
}

/** Stores the picture, or removes it, and returns what stands in `avatar` from now on. */
async function changePicture(
	realm: string,
	method: string,
	body: unknown,
	set: (avatar: string | null) => void,
) {
	if (method === 'DELETE') {
		set(null);
		return { avatar: null };
	}
	const { image } = avatarUploadRequest.parse(body);
	const name = await avatars.save(PICTURES, new Uint8Array(Buffer.from(image, 'base64')));
	if (name === undefined) throw new Refused(400, 'invalid_request');
	set(`${realm}/${name}`);
	return { avatar: `${realm}/${name}` };
}

function changeRoles(
	realm: string,
	admin: Person,
	next: Parameters<typeof replaceRoles>[2],
	id: string,
) {
	const result = replaceRoles(realm, standing(admin, realm), next);
	if (result === undefined) throw new Refused(409, 'conflict');
	if (!result) throw new Refused(403, 'forbidden');
	return { id };
}

function invitationsOf(person: Person, method: string, id: string, answer: string | undefined) {
	const own = invitations.filter(({ email }) => email === person.email);
	if (id === '' && method === 'GET') {
		const items = own.map((one) => ({
			id: one.id,
			realm: {
				slug: one.realm,
				displayName: realms.find(({ slug }) => slug === one.realm)?.displayName ?? '',
			},
			role: labelsOf(one.realm, [one.role])[0],
			invitedBy: one.invitedBy,
			expiresAt: one.expiresAt,
		}));
		return { items, next: null };
	}
	const invitation = own.find((one) => one.id === id);
	if (invitation === undefined || method !== 'POST') throw new Refused(404, 'not_found');
	invitations = invitations.filter((one) => one !== invitation);
	const { realm, role } = invitation;
	if (answer === 'accept') members.push({ realm, person, roles: [role] });
	return { realm };
}

const usersOf = (realm: string) => people.filter((one) => one.realm === realm);

const audit: { realm: string; event: Record<string, unknown> & { id: string; action: string } }[] =
	[];
function record(realm: string, admin: Person, action: string, type: string, target: string) {
	audit.unshift({
		realm,
		event: {
			id: String(audit.length + 1),
			occurredAt: now(),
			actorType: 'admin',
			actorId: admin.id,
			action,
			targetType: type,
			targetId: target,
			ip: '127.0.0.1',
			userAgent: 'e2e',
			requestId: crypto.randomUUID(),
			outcome: 'success',
			details: {},
		},
	});
}

for (const { person, ...event } of SAMPLE_EVENTS) {
	const id = people.find(({ email }) => email === SAMPLE_PEOPLE[person]?.email)?.id ?? null;
	audit.unshift({
		realm: 'default',
		event: {
			...event,
			id: String(audit.length + 1),
			actorType: 'user',
			actorId: id,
			targetType: 'user',
			targetId: id,
			ip: '203.0.113.24',
			userAgent: 'sample',
			requestId: crypto.randomUUID(),
		},
	});
}

/** One page of a list; `next` is the key of its last item if there are more. */
function pageOf<T>(
	all: readonly T[],
	limit: number,
	after: string | undefined,
	key: (item: T) => string,
) {
	const start = all.findIndex((item) => key(item) === after) + 1;
	const items = all.slice(start, start + limit);
	const last = items.at(-1);
	return { items, next: start + limit < all.length && last !== undefined ? key(last) : null };
}

async function authenticate(header: string | undefined) {
	const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
	try {
		const { payload } = await jwtVerify(token, keys, {
			issuer: ISSUER,
			audience: 'vrata-admin-api',
			algorithms: ['ES256'],
		});
		const admin = people.find(({ id }) => id === payload.sub);
		if (admin !== undefined) return { admin, mfa: payload['acr'] === 'vrata:loa:2' };
	} catch {
		// Every reason gets the same answer.
	}
	throw new Refused(401, 'unauthorized');
}

const userBody = (one: Person) => ({
	id: one.id,
	email: one.email,
	emailVerified: one.verified,
	displayName: one.name,
	avatar: one.avatar,
	status: one.disabled ? 'disabled' : 'active',
	createdAt: one.createdAt,
	lastLoginAt: one.lastLoginAt,
});

async function handle(
	method: string,
	url: URL,
	authorization: string | undefined,
	body: unknown,
): Promise<object> {
	const { admin, mfa } = await authenticate(authorization);
	if (admin.disabled) throw new Refused(403, 'forbidden');
	const write = method !== 'GET';
	if (write && !mfa) throw new Refused(403, 'forbidden');
	const [, version, first, realm = '', kind, id, action] = url.pathname
		.split('/')
		.map(decodeURIComponent);
	if (version !== 'v1') throw new Refused(404, 'not_found');
	if (first === 'me' && realm === 'avatar')
		return changePicture('system', method, body, (avatar) => {
			admin.avatar = avatar;
		});
	if (first === 'me') {
		if (write) admin.name = ownProfileRequest.parse(body).displayName;
		const roles = admin.role === undefined ? [] : [admin.role];
		const permissions = [...permissionsOf(admin), 'create_realms'];
		return { sub: admin.id, roles, permissions, mfa, account: accountBody(admin) };
	}
	if (first === 'invitations') return invitationsOf(admin, method, realm, kind);
	if (first === 'realms' && realm === '') {
		if (!write) {
			const items = realms
				.filter(({ slug }) => permissionsOf(admin, slug).includes('read'))
				.map((one) => realmBody(one, admin));
			return { items, next: null };
		}
		const { slug, displayName, locale, registrationEnabled } = realmCreateRequest.parse(body);
		if (clients.has(slug)) throw new Refused(409, 'conflict');
		const owned = members.filter(
			(one) => one.person === admin && one.roles.includes(ownerRole(one.realm)),
		);
		if (admin.role !== 'admin' && owned.length >= 3) throw new Refused(429, 'too_many');
		const created = {
			slug,
			displayName,
			locale,
			registrationEnabled,
			avatar: null,
			createdAt: now(),
		};
		realms.push(created);
		clients.set(slug, new Map());
		members.push({ realm: slug, person: admin, roles: [ownerRole(slug)] });
		record(slug, admin, 'realm.created', 'realm', slug);
		return realmBody(created, admin);
	}
	const list = clients.get(realm);
	const may = permissionsOf(admin, realm);
	if (first !== 'realms' || list === undefined || !may.includes('read'))
		throw new Refused(404, 'not_found');
	const found = realms.find(({ slug }) => slug === realm);
	if (found === undefined) throw new Refused(404, 'not_found');
	if (kind === undefined && !write) return realmBody(found, admin);
	if (kind === 'leave' && write) return changeMember(realm, admin, admin.id);
	const need = (permission: string) => {
		if (!may.includes(permission)) throw new Refused(403, 'forbidden');
	};
	if (write) {
		const credentials = kind === 'users' && (action === 'password' || action === 'mfa');
		need(
			{
				members: 'manage_members',
				invitations: 'manage_members',
				roles: 'manage_roles',
				'role-order': 'manage_roles',
				clients: 'manage_applications',
				users: credentials ? 'manage_credentials' : 'manage_users',
			}[kind ?? ''] ?? 'manage_organization',
		);
	}
	if (kind === undefined) {
		Object.assign(found, realmUpdateRequest.parse(body));
		record(realm, admin, 'realm.updated', 'realm', realm);
		return realmBody(found, admin);
	}
	if (kind === 'avatar')
		return changePicture(realm, method, body, (avatar) => {
			found.avatar = avatar;
		});
	if (kind === 'role-order') {
		const { moved, roles } = roleOrderRequest.parse(body);
		const stored = rolesOf(realm);
		const next = roles.flatMap(({ id: key, parentId }) => {
			const role = stored.find((one) => one.id === key);
			return role === undefined ? [] : [{ ...role, parentId }];
		});
		if (next.length !== stored.length) throw new Refused(409, 'conflict');
		const result = changeRoles(realm, admin, next, moved);
		record(realm, admin, 'role.moved', 'role', moved);
		return result;
	}
	if (kind === 'roles') {
		const stored = treeOf(rolesOf(realm)).order;
		if (!write) {
			const own = standing(admin, realm);
			const people = (key: string, held: readonly (readonly string[])[]) =>
				held.filter((ids) => ids.includes(key)).length;
			const items = stored.map((role) => ({
				...role,
				members: people(
					role.id,
					members.filter((one) => one.realm === realm).map((one) => one.roles),
				),
				users: people(
					role.id,
					usersOf(realm).map((one) => one.roles),
				),
				// The real answer does not have it.
				position: undefined,
				below: isBelow(realm, own, [role.id]),
				grantable: isGrantable(realm, own, role.id),
			}));
			return { items, next: null };
		}
		if (id === undefined) {
			const created = { ...roleCreateRequest.parse(body), id: crypto.randomUUID() };
			const next = [...stored, { ...created, parentId: null, position: 0, isOwner: false }];
			const result = changeRoles(realm, admin, next, created.id);
			record(realm, admin, 'role.created', 'role', created.id);
			return result;
		}
		const role = stored.find((one) => one.id === id);
		if (role === undefined) throw new Refused(404, 'not_found');
		if (role.isOwner) throw new Refused(409, 'conflict');
		if (method === 'DELETE') {
			const next = stored
				.filter((one) => one !== role)
				.map((one) => (one.parentId === id ? { ...one, parentId: role.parentId } : one));
			const result = changeRoles(realm, admin, next, id);
			for (const one of members) one.roles = one.roles.filter((key) => key !== id);
			for (const one of people) one.roles = one.roles.filter((key) => key !== id);
			record(realm, admin, 'role.deleted', 'role', id);
			return result;
		}
		const { grant = [], revoke = [], ...spec } = roleUpdateRequest.parse(body);
		const permissions = [...new Set([...role.permissions, ...grant])].filter(
			(one) => !revoke.includes(one),
		);
		const next = stored.map((one) =>
			one === role ? changed(one, { ...spec, permissions }) : one,
		);
		const result = changeRoles(realm, admin, next, id);
		record(realm, admin, 'role.updated', 'role', id);
		return result;
	}
	const query = Object.fromEntries(url.searchParams);

	if (kind === 'members') {
		if (id === undefined) {
			const items = members
				.filter((one) => one.realm === realm)
				.map(({ person, roles }) => ({
					userId: person.id,
					email: person.email,
					displayName: person.name,
					avatar: person.avatar,
					roles: labelsOf(realm, roles),
					joinedAt: createdAt,
				}));
			return { items, next: null };
		}
		const roles = method === 'PUT' ? rolesUpdateRequest.parse(body).roles : undefined;
		const result = changeMember(realm, admin, id, roles);
		const name = roles === undefined ? 'member.removed' : 'member.role_changed';
		record(realm, admin, name, 'member', id);
		return result;
	}
	if (kind === 'invitations') {
		if (!may.includes('manage_members')) throw new Refused(403, 'forbidden');
		const open = invitations.filter((one) => one.realm === realm);
		const show = ({ id: key, email, role, createdAt: at, expiresAt }: Invitation) => ({
			id: key,
			email,
			role: labelsOf(realm, [role])[0] ?? null,
			createdAt: at,
			expiresAt,
		});
		if (!write) return { items: open.map(show), next: null };
		if (method === 'DELETE') {
			invitations = invitations.filter((one) => one.realm !== realm || one.id !== id);
			return { result: 'done' };
		}
		const input = invitationCreateRequest.parse(body);
		const email = input.email.toLowerCase();
		if (members.some((one) => one.realm === realm && one.person.email === email))
			throw new Refused(409, 'conflict');
		if (!isGrantable(realm, standing(admin, realm), input.role))
			throw new Refused(403, 'forbidden');
		const invitation: Invitation = {
			id: crypto.randomUUID(),
			realm,
			email,
			role: input.role,
			invitedBy: admin.email,
			createdAt: now(),
			expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
		};
		invitations = [...invitations.filter((one) => one.realm !== realm || one.email !== email)];
		invitations.push(invitation);
		mail.push({ to: email, link: `${ORIGINS.console}/organizations` });
		record(realm, admin, 'member.invited', 'invitation', invitation.id);
		return show(invitation);
	}
	if (kind === 'clients') {
		if (method !== 'GET' && realm === 'system') throw new Refused(409, 'conflict');
		if (id === undefined) {
			if (method === 'GET') {
				const { limit, after } = pageQuery.parse(query);
				return pageOf([...list.values()], limit, after, ({ clientId }) => clientId);
			}
			const input = clientCreateRequest.parse(body);
			const { clientId } = input;
			if (list.has(clientId)) throw new Refused(409, 'conflict');
			const client = { ...input, avatar: null, createdAt: now(), updatedAt: now() };
			list.set(clientId, client);
			record(realm, admin, 'client.created', 'client', clientId);
			return { client, clientSecret: newSecret() };
		}
		const client = list.get(id);
		if (client === undefined) throw new Refused(404, 'not_found');
		if (action === 'secret' && method === 'POST') {
			record(realm, admin, 'client.secret_rotated', 'client', id);
			return { clientSecret: newSecret() };
		}
		if (action === 'avatar')
			return changePicture(realm, method, body, (avatar) => {
				list.set(id, { ...client, avatar });
			});
		if (method === 'GET') return client;
		if (action !== undefined) throw new Refused(404, 'not_found');
		const updated = changed(client, {
			...clientUpdateRequest.parse(body),
			updatedAt: now(),
		});
		list.set(id, updated);
		record(realm, admin, 'client.updated', 'client', id);
		return updated;
	}
	if (kind === 'users') {
		if (!write) need('view_users');
		const users = usersOf(realm);
		if (id === undefined) {
			const { email = '', limit, after } = userSearchQuery.parse(query);
			const items = users.filter((one) => one.email.startsWith(email.toLowerCase()));
			return pageOf(items.map(userBody), limit, after, (item) => item.id);
		}
		const user = users.find((one) => one.id === id);
		if (user === undefined) throw new Refused(404, 'not_found');
		if (method === 'GET') return accountBody(user);
		if (!isBelow(realm, standing(admin, realm), user.roles))
			throw new Refused(403, 'forbidden');
		if (action === 'avatar')
			return changePicture(realm, method, body, (avatar) => {
				user.avatar = avatar;
				record(realm, admin, 'user.avatar_changed', 'user', id);
			});
		if (action === undefined) {
			const input = userUpdateRequest.parse(body);
			const email = input.email?.toLowerCase() ?? user.email;
			if (users.some((one) => one !== user && one.email === email))
				throw new Refused(409, 'conflict');
			Object.assign(user, {
				name: input.displayName,
				email,
				verified: input.emailVerified ?? user.verified,
			});
			record(realm, admin, 'user.updated', 'user', id);
			return accountBody(user);
		}
		if (action === 'roles') {
			const { roles } = rolesUpdateRequest.parse(body);
			const own = standing(admin, realm);
			const added = roles.filter((key) => !user.roles.includes(key));
			if (!added.every((key) => isGrantable(realm, own, key) && key !== ownerRole(realm)))
				throw new Refused(403, 'forbidden');
			user.roles = roles;
			record(realm, admin, 'user.roles_changed', 'user', id);
			return { result: 'done' };
		}
		if (action === 'password') {
			const { password } = userPasswordRequest.parse(body);
			if (password.length < 15) throw new Refused(422, 'weak_password');
			user.password = password;
			record(realm, admin, 'user.password_set', 'user', id);
			return { revoked: 1 };
		}
		if (action === 'mfa') {
			user.totp = undefined;
			record(realm, admin, 'user.mfa_removed', 'user', id);
			return { revoked: 1 };
		}
		if (action !== 'revoke-sessions') user.disabled = action === 'disable';
		const names = {
			disable: 'user.disabled',
			enable: 'user.enabled',
			'revoke-sessions': 'user.sessions_revoked',
		};
		const name = Object.entries(names).find(([command]) => command === action)?.[1];
		if (name === undefined) throw new Refused(404, 'not_found');
		record(realm, admin, name, 'user', id);
		return { revoked: 1 };
	}
	if (kind === 'audit') {
		need('view_audit');
		const filter = auditQuery.parse(query);
		const items = audit
			.filter((entry) => entry.realm === realm)
			.map(({ event }) => event)
			.filter(({ action: name }) => filter.action === undefined || name === filter.action)
			.filter(
				({ targetId }) => filter.targetId === undefined || targetId === filter.targetId,
			);
		return pageOf(items, filter.limit, filter.before, (event) => event.id);
	}
	throw new Refused(404, 'not_found');
}

export function createAdminApi(): Server {
	return createServer((request, response) => {
		const { method = 'GET', headers } = request;
		const url = new URL(request.url ?? '/', 'http://admin-api.internal');
		const picture = /^\/v1\/avatars\/[^/]+\/([^/]+)$/.exec(url.pathname)?.[1];
		if (picture !== undefined) {
			authenticate(headers.authorization)
				.then(() => readPicture(picture))
				.then((file) => {
					if (file === undefined) send(response, 404, { error: 'not_found' });
					else
						response
							.writeHead(200, { 'Content-Type': file.contentType })
							.end(file.bytes);
				})
				.catch(() => {
					send(response, 401, { error: 'unauthorized' });
				});
			return;
		}
		(method === 'GET' || method === 'DELETE' ? Promise.resolve(undefined) : readJson(request))
			.then((body) => handle(method, url, headers.authorization, body))
			.then((body) => {
				send(response, 200, body);
			})
			.catch((error: unknown) => {
				if (error instanceof Refused) send(response, error.status, { error: error.code });
				else send(response, 400, { error: 'invalid_request' });
			});
	});
}
