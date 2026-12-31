// SPDX-License-Identifier: Apache-2.0
// What the console needs from admin-api v1 (docs/architecture/services.md). Pages and BFF route
// handlers use this interface; `http.ts` is the real one, `demo.ts` the one for `pnpm dev`.
import 'server-only';

import type {
	auditEventResponse,
	auditQuery,
	clientCreatedResponse,
	ClientCreateRequest,
	ClientResponse,
	clientSecretResponse,
	ClientUpdateRequest,
	InvitationCreateRequest,
	invitationResponse,
	memberChangedResponse,
	memberResponse,
	MemberRole,
	RealmCreateRequest,
	realmResponse,
	receivedInvitationResponse,
	userCommandResponse,
	userDetailsResponse,
	userResponse,
	userSearchQuery,
} from '@vrata/contracts/admin';
import type { z } from 'zod';
import type { AdministratorRole } from '../../shared/lib/administrator';

export interface Page<T> {
	readonly items: readonly T[];
	readonly next: string | null;
}

type InvitationAnswer = 'accept' | 'decline';
type Done = z.infer<typeof memberChangedResponse>;
type UserCommand = 'disable' | 'enable' | 'revoke-sessions';

export interface Administrator {
	/** Their user ID in the `system` realm. */
	readonly subject: string;
	/** Whether this sign-in used a second factor; admin-api refuses writes without one. */
	readonly mfa: boolean;
	/** As an operator of Vrata, for every organization. To show, never to decide. */
	readonly role: AdministratorRole | null;
	readonly canCreateRealms: boolean;
	readonly account: z.infer<typeof userDetailsResponse> | null;
}

export type Realm = z.infer<typeof realmResponse>;

export interface AdminApi {
	me(): Promise<Administrator>;
	/** The organizations of the caller, in pages by slug; an operator gets every one, which may be many. */
	listRealms(after?: string): Promise<Page<Realm>>;
	getRealm(realm: string): Promise<Realm>;
	createRealm(input: RealmCreateRequest): Promise<Realm>;
	listMembers(realm: string): Promise<Page<z.infer<typeof memberResponse>>>;
	setMemberRole(realm: string, userId: string, role: MemberRole): Promise<Done>;
	removeMember(realm: string, userId: string): Promise<Done>;
	/** The caller leaves. */
	leaveRealm(realm: string): Promise<Done>;
	listInvitations(realm: string): Promise<Page<z.infer<typeof invitationResponse>>>;
	createInvitation(
		realm: string,
		input: InvitationCreateRequest,
	): Promise<z.infer<typeof invitationResponse>>;
	withdrawInvitation(realm: string, invitationId: string): Promise<Done>;
	/** Of the caller, from any organization. */
	listReceivedInvitations(): Promise<Page<z.infer<typeof receivedInvitationResponse>>>;
	/** Answers with the slug of the organization. */
	answerInvitation(invitationId: string, answer: InvitationAnswer): Promise<{ realm: string }>;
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
	| 'invalid_request'
	| 'signed_out'
	| 'forbidden'
	| 'not_found'
	| 'conflict'
	| 'too_many'
	| 'unavailable';

/** Carries a code only: admin-api error internals never reach the browser. */
export class AdminApiError extends Error {
	readonly code: AdminApiErrorCode;

	constructor(code: AdminApiErrorCode) {
		super(`admin-api: ${code}`);
		this.name = 'AdminApiError';
		this.code = code;
	}
}
