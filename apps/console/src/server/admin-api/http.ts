// SPDX-License-Identifier: Apache-2.0
// The real admin-api, over the internal network (ADR-0009). It decides what the administrator
// may do; this client only attaches the access token and checks the answers.
import 'server-only';

import { z } from 'zod';
import {
	auditEventResponse,
	clientCreatedResponse,
	clientResponse,
	clientSecretResponse,
	pageOf,
	realmBrandingResponse,
	realmResponse,
	userCommandResponse,
	userDetailsResponse,
	userResponse,
} from '../../shared/api/answers';
import { ADMINISTRATOR_ROLES } from '../../shared/lib/administrator';
import { AdminApiError, type AdminApi, type AdminApiErrorCode } from './admin-api';

const TIMEOUT_MS = 10_000;
/** The most that admin-api gives at once. */
const PAGE_SIZE = 100;

const CODES: Readonly<Partial<Record<number, AdminApiErrorCode>>> = {
	400: 'invalid_request',
	401: 'signed_out',
	403: 'forbidden',
	404: 'not_found',
	409: 'conflict',
};

const meResponse = z.object({
	sub: z.string(),
	roles: z.array(z.string()),
	permissions: z.array(z.string()),
	/** Whether this sign-in used a second factor; admin-api refuses writes without one. */
	mfa: z.boolean(),
});

export interface HttpAdminApiOptions {
	readonly baseUrl: string;
	readonly accessToken: string;
	/** admin-api does not accept the token, although it has not expired. */
	readonly onUnauthorized: () => Promise<void>;
}

export function httpAdminApi({ baseUrl, accessToken, onUnauthorized }: HttpAdminApiOptions) {
	async function call<T extends z.ZodType>(
		path: readonly string[],
		answer: T,
		options: { method?: 'POST' | 'PUT'; body?: object; query?: object } = {},
	): Promise<z.output<T>> {
		const url = new URL(`${baseUrl}/v1/${path.map(encodeURIComponent).join('/')}`);
		for (const [name, value] of Object.entries(options.query ?? {})) {
			if (value !== undefined) url.searchParams.set(name, String(value));
		}
		let status: number;
		let body: unknown;
		try {
			const response = await fetch(url, {
				method: options.method ?? 'GET',
				headers: {
					Authorization: `Bearer ${accessToken}`,
					...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
				},
				...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
				cache: 'no-store',
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			status = response.status;
			body = await response.json();
		} catch {
			throw failed('no answer');
		}
		if (status === 401) await onUnauthorized();
		if (status < 200 || status > 299) {
			const code = CODES[status];
			throw code === undefined ? failed(`status ${String(status)}`) : new AdminApiError(code);
		}
		const parsed = answer.safeParse(body);
		if (!parsed.success) throw failed('an answer outside the contract');
		return parsed.data;
	}

	/** Reads a list to its end; only for lists of tens, not thousands. */
	async function everyPage<T extends z.ZodType>(path: readonly string[], item: T) {
		const items: z.output<T>[] = [];
		let after: string | null | undefined;
		do {
			const part = await call(path, pageOf(item), { query: { limit: PAGE_SIZE, after } });
			items.push(...part.items);
			if (part.next === after) throw failed('a page that points to itself');
			after = part.next;
		} while (after !== null);
		return { items, next: null };
	}

	const realms = (realm: string, ...rest: readonly string[]) => ['realms', realm, ...rest];

	const api: AdminApi = {
		me: async () => {
			const me = await call(['me'], meResponse);
			return {
				subject: me.sub,
				canWrite: me.mfa && me.permissions.includes('write'),
				role: ADMINISTRATOR_ROLES.find((role) => me.roles.includes(role)) ?? null,
			};
		},
		listRealms: () => everyPage(['realms'], realmResponse),
		getBranding: (realm) => call(realms(realm, 'branding'), realmBrandingResponse),
		setBranding: (realm, branding) =>
			call(realms(realm, 'branding'), realmBrandingResponse, {
				method: 'PUT',
				body: branding,
			}),
		// The list beside an application shows all of them.
		listClients: (realm) => everyPage(realms(realm, 'clients'), clientResponse),
		getClient: (realm, clientId) => call(realms(realm, 'clients', clientId), clientResponse),
		createClient: (realm, input) =>
			call(realms(realm, 'clients'), clientCreatedResponse, { method: 'POST', body: input }),
		updateClient: (realm, clientId, input) =>
			call(realms(realm, 'clients', clientId), clientResponse, {
				method: 'PUT',
				body: input,
			}),
		setClientHeadless: (realm, clientId, enabled) =>
			call(realms(realm, 'clients', clientId, 'headless'), clientResponse, {
				method: 'PUT',
				body: { enabled },
			}),
		setClientEmailLinks: (realm, clientId, pages) =>
			call(realms(realm, 'clients', clientId, 'email-links'), clientResponse, {
				method: 'PUT',
				body: pages,
			}),
		rotateSecret: (realm, clientId) =>
			call(realms(realm, 'clients', clientId, 'secret'), clientSecretResponse, {
				method: 'POST',
				body: {},
			}),
		searchUsers: (realm, query) =>
			call(realms(realm, 'users'), pageOf(userResponse), { query }),
		getUser: (realm, userId) => call(realms(realm, 'users', userId), userDetailsResponse),
		commandUser: (realm, userId, command) =>
			call(realms(realm, 'users', userId, command), userCommandResponse, {
				method: 'POST',
				body: {},
			}),
		queryAudit: (realm, query) =>
			call(realms(realm, 'audit'), pageOf(auditEventResponse), { query }),
	};
	return api;
}

/** For the operator's log. Says what happened, never what was in the answer. */
function failed(reason: string): AdminApiError {
	console.error(`admin-api: ${reason}`);
	return new AdminApiError('unavailable');
}
