// SPDX-License-Identifier: Apache-2.0
// What the console needs from admin-api v1 (docs/architecture/services.md). Pages and BFF route
// handlers use this interface; `http.ts` is the real one, `demo.ts` the one for `pnpm dev`.
import 'server-only';

import type {
	auditEventResponse,
	auditQuery,
	clientCreatedResponse,
	ClientCreateRequest,
	ClientEmailLinksRequest,
	ClientResponse,
	clientSecretResponse,
	ClientUpdateRequest,
	realmResponse,
	userCommandResponse,
	userDetailsResponse,
	userResponse,
	userSearchQuery,
} from '@vrata/contracts/admin';
import type { RealmBrandingRequest } from '@vrata/contracts/branding';
import type { z } from 'zod';
import type { AdministratorRole } from '../../shared/lib/administrator';

export interface Page<T> {
	readonly items: readonly T[];
	readonly next: string | null;
}

type UserCommand = 'disable' | 'enable' | 'revoke-sessions';

export interface Administrator {
	/** Their user ID in the `system` realm. */
	readonly subject: string;
	/** Whether their role and this sign-in allow changes. The API checks again on every write. */
	readonly canWrite: boolean;
	/** To show, never to decide. `null` for a role that this console does not know. */
	readonly role: AdministratorRole | null;
}

export interface AdminApi {
	me(): Promise<Administrator>;
	listRealms(): Promise<Page<z.infer<typeof realmResponse>>>;
	getBranding(realm: string): Promise<RealmBrandingRequest>;
	setBranding(realm: string, branding: RealmBrandingRequest): Promise<RealmBrandingRequest>;
	listClients(realm: string): Promise<Page<ClientResponse>>;
	getClient(realm: string, clientId: string): Promise<ClientResponse>;
	createClient(
		realm: string,
		input: ClientCreateRequest,
	): Promise<z.infer<typeof clientCreatedResponse>>;
	updateClient(
		realm: string,
		clientId: string,
		input: ClientUpdateRequest,
	): Promise<ClientResponse>;
	setClientHeadless(realm: string, clientId: string, enabled: boolean): Promise<ClientResponse>;
	setClientEmailLinks(
		realm: string,
		clientId: string,
		pages: ClientEmailLinksRequest,
	): Promise<ClientResponse>;
	rotateSecret(realm: string, clientId: string): Promise<z.infer<typeof clientSecretResponse>>;
	searchUsers(
		realm: string,
		query: z.infer<typeof userSearchQuery>,
	): Promise<Page<z.infer<typeof userResponse>>>;
	getUser(realm: string, userId: string): Promise<z.infer<typeof userDetailsResponse>>;
	commandUser(
		realm: string,
		userId: string,
		command: UserCommand,
	): Promise<z.infer<typeof userCommandResponse>>;
	queryAudit(
		realm: string,
		query: z.infer<typeof auditQuery>,
	): Promise<Page<z.infer<typeof auditEventResponse>>>;
}

export type AdminApiErrorCode =
	'invalid_request' | 'signed_out' | 'forbidden' | 'not_found' | 'conflict' | 'unavailable';

/** Carries a code only: admin-api error internals never reach the browser. */
export class AdminApiError extends Error {
	readonly code: AdminApiErrorCode;

	constructor(code: AdminApiErrorCode) {
		super(`admin-api: ${code}`);
		this.name = 'AdminApiError';
		this.code = code;
	}
}
