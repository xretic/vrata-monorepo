// SPDX-License-Identifier: Apache-2.0
// The real admin-api, over the internal network (ADR-0009). It decides what the administrator
// may do; this client only attaches the access token and checks the answers.
import 'server-only';

import type { z } from 'zod';
import {
	auditEventResponse,
	avatarResponse,
	clientCreatedResponse,
	clientResponse,
	clientSecretResponse,
	invitationAnsweredResponse,
	invitationResponse,
	meResponse,
	memberChangedResponse,
	memberResponse,
	pageOf,
	realmResponse,
	receivedInvitationResponse,
	roleChangedResponse,
	roleResponse,
	userCommandResponse,
	userDetailsResponse,
	userResponse,
} from '../../shared/api/answers';
import { ADMINISTRATOR_ROLES } from '../../shared/lib/administrator';
import {
	AdminApiError,
	type AdminApi,
	type AdminApiErrorCode,
	type AvatarOwner,
} from './admin-api';

const TIMEOUT_MS = 10_000;
/** The most that admin-api gives at once. */
const PAGE_SIZE = 100;

const PICTURE_TYPES: readonly string[] = ['image/webp', 'image/png', 'image/jpeg'];

function pathOf(owner: AvatarOwner): readonly string[] {
	if (owner.type === 'me') return ['me'];
	const realm = ['realms', owner.realm];
	return owner.type === 'realm' ? realm : [...realm, `${owner.type}s`, owner.id];
}

const CODES: Readonly<Partial<Record<number, AdminApiErrorCode>>> = {
	400: 'invalid_request',
	401: 'signed_out',
	403: 'forbidden',
	404: 'not_found',
	409: 'conflict',
	422: 'weak_password',
	429: 'too_many',
};

export interface HttpAdminApiOptions {
	readonly baseUrl: string;
	readonly accessToken: string;
	/** admin-api does not accept the token, although it has not expired. */
	readonly onUnauthorized: () => Promise<void>;
}

export function httpAdminApi({ baseUrl, accessToken, onUnauthorized }: HttpAdminApiOptions) {
	/** Sends a request and refuses every answer but a good one. */
	async function send<T>(
		path: readonly string[],
		options: { method?: 'POST' | 'PUT' | 'DELETE'; body?: object; query?: object },
		read: (response: Response) => Promise<T>,
	): Promise<T> {
		const url = new URL(`${baseUrl}/v1/${path.map(encodeURIComponent).join('/')}`);
		for (const [name, value] of Object.entries(options.query ?? {})) {
			if (value !== undefined) url.searchParams.set(name, String(value));
		}
		let status: number;
		let body: T;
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
			body = await read(response);
		} catch {
			throw failed('no answer');
		}
		if (status === 401) await onUnauthorized();
		if (status < 200 || status > 299) {
			const code = CODES[status];
			throw code === undefined ? failed(`status ${String(status)}`) : new AdminApiError(code);
		}
		return body;
	}

	async function call<T extends z.ZodType>(
		path: readonly string[],
		answer: T,
		options: { method?: 'POST' | 'PUT' | 'DELETE'; body?: object; query?: object } = {},
	): Promise<z.output<T>> {
		const body = await send<unknown>(path, options, (response) => response.json());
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

	const administrator = (me: z.output<typeof meResponse>) => ({
		subject: me.sub,
		mfa: me.mfa,
		role: ADMINISTRATOR_ROLES.find((role) => me.roles.includes(role)) ?? null,
		canCreateRealms: me.mfa && me.permissions.includes('create_realms'),
		account: me.account,
	});

	const api: AdminApi = {
		me: async () => administrator(await call(['me'], meResponse)),
		updateMe: async (input) =>
			administrator(await call(['me'], meResponse, { method: 'PUT', body: input })),
		setAvatar: (owner, image) =>
			call([...pathOf(owner), 'avatar'], avatarResponse, {
				...(image === null ? { method: 'DELETE' } : { method: 'PUT', body: { image } }),
			}),
		readAvatar: async (owner, name) => {
			const picture = await send(['avatars', owner, name], {}, async (response) => ({
				bytes: await response.arrayBuffer(),
				type: response.headers.get('content-type') ?? '',
			}));
			// It goes on to the browser under our own address.
			if (!PICTURE_TYPES.includes(picture.type)) throw failed('no picture');
			return picture;
		},
		listRealms: (after) =>
			call(['realms'], pageOf(realmResponse), { query: { limit: PAGE_SIZE, after } }),
		getRealm: (realm) => call(realms(realm), realmResponse),
		updateRealm: (realm, input) =>
			call(realms(realm), realmResponse, { method: 'PUT', body: input }),
		// Roles are in the order of the tree, and never more than one page.
		listRoles: (realm, about) =>
			call(realms(realm, 'roles'), pageOf(roleResponse), { query: { about } }),
		createRole: (realm, input) =>
			call(realms(realm, 'roles'), roleChangedResponse, { method: 'POST', body: input }),
		updateRole: (realm, roleId, input) =>
			call(realms(realm, 'roles', roleId), roleChangedResponse, {
				method: 'PUT',
				body: input,
			}),
		deleteRole: (realm, roleId) =>
			call(realms(realm, 'roles', roleId), roleChangedResponse, { method: 'DELETE' }),
		arrangeRoles: (realm, input) =>
			call(realms(realm, 'role-order'), roleChangedResponse, { method: 'PUT', body: input }),
		createRealm: (input) => call(['realms'], realmResponse, { method: 'POST', body: input }),
		listMembers: (realm) => everyPage(realms(realm, 'members'), memberResponse),
		setMemberRoles: (realm, userId, roles) =>
			call(realms(realm, 'members', userId), memberChangedResponse, {
				method: 'PUT',
				body: { roles },
			}),
		removeMember: (realm, userId) =>
			call(realms(realm, 'members', userId), memberChangedResponse, { method: 'DELETE' }),
		leaveRealm: (realm) =>
			call(realms(realm, 'leave'), memberChangedResponse, { method: 'POST', body: {} }),
		listInvitations: (realm) => call(realms(realm, 'invitations'), pageOf(invitationResponse)),
		createInvitation: (realm, input) =>
			call(realms(realm, 'invitations'), invitationResponse, { method: 'POST', body: input }),
		withdrawInvitation: (realm, invitationId) =>
			call(realms(realm, 'invitations', invitationId), memberChangedResponse, {
				method: 'DELETE',
			}),
		listReceivedInvitations: () => call(['invitations'], pageOf(receivedInvitationResponse)),
		answerInvitation: (invitationId, answer) =>
			call(['invitations', invitationId, answer], invitationAnsweredResponse, {
				method: 'POST',
				body: {},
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
		rotateSecret: (realm, clientId) =>
			call(realms(realm, 'clients', clientId, 'secret'), clientSecretResponse, {
				method: 'POST',
				body: {},
			}),
		searchUsers: (realm, query) =>
			call(realms(realm, 'users'), pageOf(userResponse), { query }),
		getUser: (realm, userId) => call(realms(realm, 'users', userId), userDetailsResponse),
		updateUser: (realm, userId, input) =>
			call(realms(realm, 'users', userId), userDetailsResponse, {
				method: 'PUT',
				body: input,
			}),
		setUserPassword: (realm, userId, password) =>
			call(realms(realm, 'users', userId, 'password'), userCommandResponse, {
				method: 'PUT',
				body: { password },
			}),
		removeUserFactors: (realm, userId) =>
			call(realms(realm, 'users', userId, 'mfa'), userCommandResponse, { method: 'DELETE' }),
		setUserRoles: (realm, userId, roles) =>
			call(realms(realm, 'users', userId, 'roles'), memberChangedResponse, {
				method: 'PUT',
				body: { roles },
			}),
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
