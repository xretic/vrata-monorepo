// SPDX-License-Identifier: Apache-2.0
// Stand-in for apps/admin-api: the same contracts and the same checks of the access token
// (signature, issuer, audience, role, second factor for writes), with data in memory.
import { createServer, type Server } from 'node:http';
import {
	auditQuery,
	clientCreateRequest,
	clientUpdateRequest,
	invitationCreateRequest,
	memberUpdateRequest,
	pageQuery,
	realmCreateRequest,
	userSearchQuery,
	type ClientResponse,
	type MemberRole,
} from '@vrata/contracts/admin';
import { base64url, createRemoteJWKSet, jwtVerify } from 'jose';
import { mail, people, type Person } from './directory.ts';
import { readJson, send } from './http.ts';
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
const realms: { slug: string; displayName: string; createdAt: string }[] = REALMS.map((slug) => ({
	slug,
	displayName: REALM_NAMES[slug],
	createdAt,
}));
interface Member {
	readonly realm: string;
	readonly person: Person;
	role: MemberRole;
}
interface Invitation {
	readonly id: string;
	readonly realm: string;
	readonly email: string;
	readonly role: MemberRole;
	readonly invitedBy: string;
	readonly createdAt: string;
	readonly expiresAt: string;
}
let members: Member[] = [];
let invitations: Invitation[] = [];

/** As an operator, or as a member of this organization (ADR-0024). */
function permissionsOf(person: Person, realm?: string): readonly string[] {
	const operator = person.role === undefined ? [] : ['read', 'write'];
	const role = members.find((one) => one.realm === realm && one.person === person)?.role;
	const member = role === undefined ? [] : ['read', 'write', 'manage_members'];
	return [
		...new Set([
			...operator.slice(0, person.role === 'admin' ? 2 : 1),
			...member.slice(0, role === 'owner' ? 3 : role === 'admin' ? 2 : 1),
		]),
	];
}
const realmBody = (realm: (typeof realms)[number], person: Person) => ({
	...realm,
	role: members.find((one) => one.realm === realm.slug && one.person === person)?.role ?? null,
	permissions: permissionsOf(person, realm.slug),
});
const accountBody = (one: Person) => ({
	...userBody(one),
	hasPassword: one.password !== undefined,
	mfa: one.totp !== undefined,
});

function changeMember(realm: string, userId: string, role: MemberRole | undefined) {
	const before = members.find((one) => one.realm === realm && one.person.id === userId);
	if (before === undefined) throw new Refused(404, 'not_found');
	const owners = members.filter((one) => one.realm === realm && one.role === 'owner');
	if (role !== 'owner' && owners.length === 1 && owners[0] === before)
		throw new Refused(409, 'conflict');
	if (role === undefined) members = members.filter((one) => one !== before);
	else before.role = role;
	return { result: 'done' };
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
			role: one.role,
			invitedBy: one.invitedBy,
			expiresAt: one.expiresAt,
		}));
		return { items, next: null };
	}
	const invitation = own.find((one) => one.id === id);
	if (invitation === undefined || method !== 'POST') throw new Refused(404, 'not_found');
	invitations = invitations.filter((one) => one !== invitation);
	const { realm, role } = invitation;
	if (answer === 'accept') members.push({ realm, person, role });
	return { realm };
}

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
	if (first === 'me') {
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
		const { slug, displayName } = realmCreateRequest.parse(body);
		if (clients.has(slug)) throw new Refused(409, 'conflict');
		const owned = members.filter((one) => one.person === admin && one.role === 'owner');
		if (admin.role !== 'admin' && owned.length >= 3) throw new Refused(429, 'too_many');
		const created = { slug, displayName, createdAt: now() };
		realms.push(created);
		clients.set(slug, new Map());
		members.push({ realm: slug, person: admin, role: 'owner' });
		record(slug, admin, 'realm.created', 'realm', slug);
		return realmBody(created, admin);
	}
	const list = clients.get(realm);
	const may = permissionsOf(admin, realm);
	if (first !== 'realms' || list === undefined || !may.includes('read'))
		throw new Refused(404, 'not_found');
	if (kind === undefined && !write) {
		const found = realms.find(({ slug }) => slug === realm);
		if (found !== undefined) return realmBody(found, admin);
	}
	if (kind === 'leave' && write) return changeMember(realm, admin.id, undefined);
	const managing = kind === 'members' || kind === 'invitations';
	if (write && !may.includes(managing ? 'manage_members' : 'write'))
		throw new Refused(403, 'forbidden');
	const query = Object.fromEntries(url.searchParams);

	if (kind === 'members') {
		if (id === undefined) {
			const items = members
				.filter((one) => one.realm === realm)
				.map(({ person, role }) => ({
					userId: person.id,
					email: person.email,
					displayName: person.name,
					role,
					joinedAt: createdAt,
				}));
			return { items, next: null };
		}
		const role = method === 'PUT' ? memberUpdateRequest.parse(body).role : undefined;
		const result = changeMember(realm, id, role);
		const name = role === undefined ? 'member.removed' : 'member.role_changed';
		record(realm, admin, name, 'member', id);
		return result;
	}
	if (kind === 'invitations') {
		if (!may.includes('manage_members')) throw new Refused(403, 'forbidden');
		const open = invitations.filter((one) => one.realm === realm);
		const show = ({ id: key, email, role, createdAt: at, expiresAt }: Invitation) => ({
			id: key,
			email,
			role,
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
			const client = { ...input, createdAt: now(), updatedAt: now() };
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
		if (method === 'GET') return client;
		if (action !== undefined) throw new Refused(404, 'not_found');
		const updated = { ...client, ...clientUpdateRequest.parse(body), updatedAt: now() };
		list.set(id, updated);
		record(realm, admin, 'client.updated', 'client', id);
		return updated;
	}
	if (kind === 'users') {
		const users = people.filter((one) => one.realm === realm);
		if (id === undefined) {
			const { email = '', limit, after } = userSearchQuery.parse(query);
			const items = users.filter((one) => one.email.startsWith(email.toLowerCase()));
			return pageOf(items.map(userBody), limit, after, (item) => item.id);
		}
		const user = users.find((one) => one.id === id);
		if (user === undefined) throw new Refused(404, 'not_found');
		if (method === 'GET') return accountBody(user);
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
