// SPDX-License-Identifier: Apache-2.0
// Test helper: an in-memory AdminServices that records every call. Storage semantics are tested
// against PGlite in @vrata/db (test/admin-management.test.ts); this only drives the HTTP layer.

import type { RealmBrandingRequest } from '@vrata/contracts/branding';
import type { AdminActor, AuditRecord, ClientSummary, RealmSummary, UserDetails } from '@vrata/db';
import type { AdminServices } from './services.js';

export const REALM_ID = '0190a1b2-0000-7000-8000-000000000001';
export const USER_ID = '0190a1b2-0000-7000-8000-0000000000aa';

export function fakeServices() {
	const calls: {
		readonly method: string;
		readonly actor?: AdminActor;
		readonly args: unknown[];
	}[] = [];
	const realms = new Map<string, RealmSummary>();
	let branding: RealmBrandingRequest = { logo: null, primaryColor: null };
	const clients = new Map<string, ClientSummary>();
	const secrets = new Map<string, string>();
	const at = new Date('2026-12-16T10:00:00Z');
	const user: UserDetails = {
		id: USER_ID,
		email: 'ann@example.test',
		emailVerified: true,
		displayName: null,
		status: 'active',
		createdAt: at,
		lastLoginAt: null,
		hasPassword: true,
		mfa: false,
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

	const services: AdminServices = {
		findRealm: (slug) => Promise.resolve(slug === 'acme' ? { id: REALM_ID } : undefined),
		listRealms: (page) => {
			record('listRealms', [page]);
			return Promise.resolve([...realms.values()].slice(0, page.limit));
		},
		createRealm: (input, actor) => {
			record('createRealm', [input], actor);
			if (realms.has(input.slug)) return Promise.resolve({ ok: false, reason: 'slug_taken' });
			const realm = { slug: input.slug, displayName: input.displayName, createdAt: at };
			realms.set(input.slug, realm);
			return Promise.resolve({ ok: true, realm });
		},
		getRealmBranding: () => Promise.resolve(branding),
		setRealmBranding: (realmId, next, actor) => {
			record('setRealmBranding', [realmId, next], actor);
			branding = next;
			return Promise.resolve(branding);
		},
		listClients: (realmId, page) => {
			record('listClients', [realmId, page]);
			return Promise.resolve([...clients.values()].slice(0, page.limit));
		},
		getClient: (_realmId, clientId) => Promise.resolve(clients.get(clientId)),
		createClient: (realmId, input, actor) => {
			record('createClient', [realmId, input], actor);
			if (clients.has(input.clientId))
				return Promise.resolve({ ok: false, reason: 'client_id_taken' });
			const client: ClientSummary = {
				clientId: input.clientId,
				name: input.name,
				type: input.type,
				firstParty: input.firstParty,
				headless: false,
				verifyEmailUri: null,
				resetPasswordUri: null,
				redirectUris: input.redirectUris,
				postLogoutRedirectUris: input.postLogoutRedirectUris,
				grantTypes: input.grantTypes,
				createdAt: at,
				updatedAt: at,
			};
			clients.set(input.clientId, client);
			if (input.type === 'public') return Promise.resolve({ ok: true, client });
			counter += 1;
			const secret = `secret-${String(counter)}`;
			secrets.set(input.clientId, secret);
			return Promise.resolve({ ok: true, client, secret });
		},
		updateClient: (realmId, clientId, spec, actor) => {
			record('updateClient', [realmId, clientId, spec], actor);
			const current = clients.get(clientId);
			if (current === undefined) return Promise.resolve(undefined);
			const updated = { ...current, ...spec };
			clients.set(clientId, updated);
			return Promise.resolve(updated);
		},
		setClientHeadless: (realmId, clientId, enabled, actor) => {
			record('setClientHeadless', [realmId, clientId, enabled], actor);
			const current = clients.get(clientId);
			if (current === undefined) return Promise.resolve({ ok: false, reason: 'not_found' });
			if (current.type === 'public')
				return Promise.resolve({ ok: false, reason: 'public_client' });
			const client = { ...current, headless: enabled };
			clients.set(clientId, client);
			return Promise.resolve({ ok: true, client });
		},
		setClientEmailLinks: (realmId, clientId, pages, actor) => {
			record('setClientEmailLinks', [realmId, clientId, pages], actor);
			const current = clients.get(clientId);
			if (current === undefined) return Promise.resolve({ ok: false, reason: 'not_found' });
			if (current.type === 'public')
				return Promise.resolve({ ok: false, reason: 'public_client' });
			const client = { ...current, ...pages };
			clients.set(clientId, client);
			return Promise.resolve({ ok: true, client });
		},
		rotateClientSecret: (realmId, clientId, actor) => {
			record('rotateClientSecret', [realmId, clientId], actor);
			const current = clients.get(clientId);
			if (current === undefined) return Promise.resolve({ ok: false, reason: 'not_found' });
			if (current.type === 'public')
				return Promise.resolve({ ok: false, reason: 'public_client' });
			counter += 1;
			return Promise.resolve({ ok: true, secret: `secret-${String(counter)}` });
		},
		searchUsers: (realmId, query) => {
			record('searchUsers', [realmId, query]);
			return Promise.resolve([user]);
		},
		getUser: (_realmId, userId) => Promise.resolve(userId === USER_ID ? user : undefined),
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
		queryAudit: (realmId, query) => {
			record('queryAudit', [realmId, query]);
			return Promise.resolve([event, { ...event, id: '6' }].slice(0, query.limit));
		},
	};
	return { services, calls, secrets };
}
