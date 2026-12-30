// SPDX-License-Identifier: Apache-2.0
// Stand-in for apps/admin-api: the same contracts and the same checks of the access token
// (signature, issuer, audience, role, second factor for writes), with data in memory.
import { createServer, type Server } from 'node:http';
import {
	auditQuery,
	clientCreateRequest,
	clientEmailLinksRequest,
	clientHeadlessRequest,
	clientUpdateRequest,
	pageQuery,
	userSearchQuery,
	type ClientResponse,
} from '@vrata/contracts/admin';
import { realmBrandingRequest } from '@vrata/contracts/branding';
import { base64url, createRemoteJWKSet, jwtVerify } from 'jose';
import { branding, REALM_NAMES } from './branding.ts';
import { people, type Person } from './directory.ts';
import { readJson, send } from './http.ts';
import { SAMPLE_CLIENTS, SAMPLE_EVENTS, SAMPLE_PEOPLE } from './samples.ts';
import { ORIGINS, PORTS, REALMS } from './settings.ts';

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
	if (admin.role === undefined) throw new Refused(403, 'forbidden');
	const [, version, first, realm = '', kind, id, action] = url.pathname
		.split('/')
		.map(decodeURIComponent);
	if (version !== 'v1') throw new Refused(404, 'not_found');
	if (first === 'me') {
		const permissions = admin.role === 'admin' ? ['read', 'write'] : ['read'];
		return { sub: admin.id, roles: [admin.role], permissions, mfa };
	}
	if (first === 'realms' && realm === '' && method === 'GET') {
		const createdAt = '2026-10-01T08:00:00.000Z';
		return {
			items: REALMS.map((slug) => ({ slug, displayName: REALM_NAMES[slug], createdAt })),
			next: null,
		};
	}
	const list = clients.get(realm);
	if (first !== 'realms' || list === undefined) throw new Refused(404, 'not_found');
	if (method !== 'GET' && (admin.role !== 'admin' || !mfa)) throw new Refused(403, 'forbidden');
	const query = Object.fromEntries(url.searchParams);

	if (kind === 'branding') {
		if (method === 'PUT') {
			branding.set(realm, realmBrandingRequest.parse(body));
			record(realm, admin, 'realm.branding_changed', 'realm', realm);
		}
		return branding.get(realm) ?? {};
	}
	if (kind === 'clients') {
		if (id === undefined) {
			if (method === 'GET') {
				const { limit, after } = pageQuery.parse(query);
				return pageOf([...list.values()], limit, after, ({ clientId }) => clientId);
			}
			const { clientId, type, ...spec } = clientCreateRequest.parse(body);
			if (list.has(clientId)) throw new Refused(409, 'conflict');
			const at = { createdAt: now(), updatedAt: now() };
			const links = { verifyEmailUri: null, resetPasswordUri: null };
			const client = { clientId, type, ...spec, headless: false, ...links, ...at };
			list.set(clientId, client);
			record(realm, admin, 'client.created', 'client', clientId);
			return { client, ...(type === 'confidential' ? { clientSecret: newSecret() } : {}) };
		}
		const client = list.get(id);
		if (client === undefined) throw new Refused(404, 'not_found');
		if (action === 'secret' && method === 'POST') {
			if (client.type === 'public') throw new Refused(409, 'conflict');
			record(realm, admin, 'client.secret_rotated', 'client', id);
			return { clientSecret: newSecret() };
		}
		if (method === 'GET') return client;
		const changes = {
			headless: () => ({ headless: clientHeadlessRequest.parse(body).enabled }),
			'email-links': () => clientEmailLinksRequest.parse(body),
		};
		const change = action === 'headless' || action === 'email-links' ? action : undefined;
		if (change !== undefined && (client.type === 'public' || realm === 'system')) {
			throw new Refused(409, 'conflict');
		}
		const updated = {
			...client,
			...(change === undefined ? clientUpdateRequest.parse(body) : changes[change]()),
			updatedAt: now(),
		};
		list.set(id, updated);
		const names = {
			headless: 'client.headless_changed',
			'email-links': 'client.email_links_changed',
		};
		const name = change === undefined ? 'client.updated' : names[change];
		record(realm, admin, name, 'client', id);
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
		if (method === 'GET') {
			const factors = {
				hasPassword: user.password !== undefined,
				mfa: user.totp !== undefined,
			};
			return { ...userBody(user), ...factors };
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
		(method === 'GET' ? Promise.resolve(undefined) : readJson(request))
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
