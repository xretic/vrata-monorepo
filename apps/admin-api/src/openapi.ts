// SPDX-License-Identifier: Apache-2.0
// The OpenAPI 3.1 document of the v1 API (B1.20, ADR-0016), generated from the Zod contracts that
// the controllers use. `openapi.test.ts` compares the list below with the real routes and keeps
// `apps/admin-api/openapi.json` up to date, so every change of the API is visible in review.

import {
	auditEventResponse,
	auditQuery,
	avatarResponse,
	avatarUploadRequest,
	capabilitiesResponse,
	clientCreatedResponse,
	clientCreateRequest,
	clientIdParam,
	clientResponse,
	clientSecretResponse,
	clientUpdateRequest,
	invitationAnsweredResponse,
	invitationCreateRequest,
	invitationIdParam,
	invitationResponse,
	memberChangedResponse,
	memberPageQuery,
	memberResponse,
	memberUpdateRequest,
	meResponse,
	pageOf,
	pageQuery,
	realmCreateRequest,
	realmPageQuery,
	realmResponse,
	realmSlug,
	receivedInvitationResponse,
	userCommandResponse,
	userDetailsResponse,
	userIdParam,
	userResponse,
	userSearchQuery,
} from '@vrata/contracts/admin';
import { errorBody } from '@vrata/server';
import { z } from 'zod';
import type { Permission } from './auth/permissions.js';

const SCHEMAS = {
	AuditPage: pageOf(auditEventResponse),
	Avatar: avatarResponse,
	AvatarUpload: avatarUploadRequest,
	Capabilities: capabilitiesResponse,
	Client: clientResponse,
	ClientCreate: clientCreateRequest,
	ClientCreated: clientCreatedResponse,
	ClientPage: pageOf(clientResponse),
	ClientSecret: clientSecretResponse,
	ClientUpdate: clientUpdateRequest,
	Invitation: invitationResponse,
	InvitationAnswered: invitationAnsweredResponse,
	InvitationCreate: invitationCreateRequest,
	InvitationPage: pageOf(invitationResponse),
	Me: meResponse,
	MemberChanged: memberChangedResponse,
	MemberPage: pageOf(memberResponse),
	MemberUpdate: memberUpdateRequest,
	Realm: realmResponse,
	RealmCreate: realmCreateRequest,
	RealmPage: pageOf(realmResponse),
	ReceivedInvitationPage: pageOf(receivedInvitationResponse),
	User: userDetailsResponse,
	UserPage: pageOf(userResponse),
	UserSessionsRevoked: userCommandResponse,
} as const;
type SchemaName = keyof typeof SCHEMAS;

const PATH_PARAMETERS = {
	realm: realmSlug,
	clientId: clientIdParam,
	userId: userIdParam,
	invitationId: invitationIdParam,
	owner: realmSlug,
	name: z.string(),
} as const;

interface Operation {
	readonly id: string;
	readonly method: 'get' | 'post' | 'put' | 'delete';
	readonly path: string;
	readonly permission: Permission;
	readonly summary: string;
	readonly query?: z.ZodObject;
	readonly body?: SchemaName;
	readonly status: 200 | 201;
	/** `picture`: the file itself. */
	readonly answer: SchemaName | 'picture';
	/** What 409 means here; absent if the operation has no conflict. */
	readonly conflict?: string;
	/** What 429 means here; absent if the operation has no limit. */
	readonly limit?: string;
}

const SYSTEM_CLIENT = 'The client of the console comes from the configuration of the installation.';
const CLIENTS = '/v1/realms/{realm}/clients';
const USERS = '/v1/realms/{realm}/users';
const MEMBERS = '/v1/realms/{realm}/members';
const INVITATIONS = '/v1/realms/{realm}/invitations';
const AVATARS = [
	{
		of: 'Realm',
		path: '/v1/realms/{realm}/avatar',
		permission: 'write',
		whose: 'an organization',
	},
	{
		of: 'Client',
		path: `${CLIENTS}/{clientId}/avatar`,
		permission: 'write',
		whose: 'an application',
	},
	{ of: 'User', path: `${USERS}/{userId}/avatar`, permission: 'write', whose: 'a user' },
	{ of: 'Me', path: '/v1/me/avatar', permission: 'signed_in', whose: 'the caller' },
] as const;
const LAST_OWNER = 'They are the last active owner of the organization.';

export const OPERATIONS: readonly Operation[] = [
	{
		id: 'getMe',
		method: 'get',
		path: '/v1/me',
		permission: 'signed_in',
		summary: 'The administrator the token belongs to, and what they may do.',
		status: 200,
		answer: 'Me',
	},
	{
		id: 'getCapabilities',
		method: 'get',
		path: '/v1/capabilities',
		permission: 'read',
		summary: 'What this server offers: features, license state, extensions.',
		status: 200,
		answer: 'Capabilities',
	},
	{
		id: 'listRealms',
		method: 'get',
		path: '/v1/realms',
		permission: 'signed_in',
		summary: 'Realms (organizations) of the caller; for an operator, every one.',
		query: realmPageQuery,
		status: 200,
		answer: 'RealmPage',
	},
	{
		id: 'getRealm',
		method: 'get',
		path: '/v1/realms/{realm}',
		permission: 'read',
		summary: 'One realm (organization), with what the caller may do there.',
		status: 200,
		answer: 'Realm',
	},
	{
		id: 'createRealm',
		method: 'post',
		path: '/v1/realms',
		permission: 'signed_in',
		summary:
			'Creates a realm (organization) with its own users, clients, keys and issuer. The caller becomes its owner. Needs a second factor and `create_realms` in the answer of `/v1/me`.',
		body: 'RealmCreate',
		status: 201,
		answer: 'Realm',
		conflict: 'The slug is taken.',
		limit: 'The caller has created 3 organizations already, and is not an operator.',
	},
	{
		id: 'listClients',
		method: 'get',
		path: CLIENTS,
		permission: 'read',
		summary: 'Clients of a realm. Never contains a secret.',
		query: pageQuery,
		status: 200,
		answer: 'ClientPage',
	},
	{
		id: 'createClient',
		method: 'post',
		path: CLIENTS,
		permission: 'write',
		summary:
			'Creates an application: the backend of a site. Its secret is shown only in this answer.',
		body: 'ClientCreate',
		status: 201,
		answer: 'ClientCreated',
		conflict:
			'The client ID is taken (client IDs are unique across realms), or the realm is `system`.',
	},
	{
		id: 'getClient',
		method: 'get',
		path: `${CLIENTS}/{clientId}`,
		permission: 'read',
		summary: 'One client. Never contains a secret.',
		status: 200,
		answer: 'Client',
	},
	{
		id: 'updateClient',
		method: 'put',
		path: `${CLIENTS}/{clientId}`,
		permission: 'write',
		summary:
			'Replaces the name and the pages of the site that links in e-mails lead to. They get one-time tokens in the URL fragment.',
		body: 'ClientUpdate',
		status: 200,
		answer: 'Client',
		conflict: SYSTEM_CLIENT,
	},
	{
		id: 'rotateClientSecret',
		method: 'post',
		path: `${CLIENTS}/{clientId}/secret`,
		permission: 'write',
		summary:
			'Creates a new secret, shown only in this answer. The old one stops working within a minute.',
		status: 201,
		answer: 'ClientSecret',
		conflict: SYSTEM_CLIENT,
	},
	{
		id: 'searchUsers',
		method: 'get',
		path: USERS,
		permission: 'read',
		summary: 'Users of a realm, optionally by the beginning of the e-mail address.',
		query: userSearchQuery,
		status: 200,
		answer: 'UserPage',
	},
	{
		id: 'getUser',
		method: 'get',
		path: `${USERS}/{userId}`,
		permission: 'read',
		summary: 'One user.',
		status: 200,
		answer: 'User',
	},
	{
		id: 'disableUser',
		method: 'post',
		path: `${USERS}/{userId}/disable`,
		permission: 'write',
		summary: 'Disables a user and ends all their sessions, grants and tokens.',
		status: 200,
		answer: 'UserSessionsRevoked',
		conflict: 'Administrators cannot disable themselves.',
	},
	{
		id: 'enableUser',
		method: 'post',
		path: `${USERS}/{userId}/enable`,
		permission: 'write',
		summary: 'Enables a disabled user.',
		status: 200,
		answer: 'UserSessionsRevoked',
	},
	{
		id: 'revokeUserSessions',
		method: 'post',
		path: `${USERS}/{userId}/revoke-sessions`,
		permission: 'write',
		summary: 'Ends all sessions, grants and tokens of a user.',
		status: 200,
		answer: 'UserSessionsRevoked',
	},
	{
		id: 'queryAudit',
		method: 'get',
		path: '/v1/realms/{realm}/audit',
		permission: 'read',
		summary: 'Audit events of a realm, newest first.',
		query: auditQuery,
		status: 200,
		answer: 'AuditPage',
	},
	{
		id: 'listMembers',
		method: 'get',
		path: MEMBERS,
		permission: 'read',
		summary: 'People who work in an organization, with their role.',
		query: memberPageQuery,
		status: 200,
		answer: 'MemberPage',
	},
	{
		id: 'updateMember',
		method: 'put',
		path: `${MEMBERS}/{userId}`,
		permission: 'manage_members',
		summary: 'Gives a member another role.',
		body: 'MemberUpdate',
		status: 200,
		answer: 'MemberChanged',
		conflict: LAST_OWNER,
	},
	{
		id: 'removeMember',
		method: 'delete',
		path: `${MEMBERS}/{userId}`,
		permission: 'manage_members',
		summary: 'Takes a member out of the organization. Their account stays.',
		status: 200,
		answer: 'MemberChanged',
		conflict: LAST_OWNER,
	},
	{
		id: 'leaveRealm',
		method: 'post',
		path: '/v1/realms/{realm}/leave',
		permission: 'read',
		summary: 'Takes the caller out of the organization.',
		status: 200,
		answer: 'MemberChanged',
		conflict: LAST_OWNER,
	},
	{
		id: 'listInvitations',
		method: 'get',
		path: INVITATIONS,
		permission: 'manage_members',
		summary: 'Open invitations of an organization, newest first.',
		status: 200,
		answer: 'InvitationPage',
	},
	{
		id: 'createInvitation',
		method: 'post',
		path: INVITATIONS,
		permission: 'manage_members',
		summary:
			'Invites an address by e-mail, for 7 days. Replaces an open invitation of the same address.',
		body: 'InvitationCreate',
		status: 201,
		answer: 'Invitation',
		conflict: 'The address belongs to a member.',
		limit: 'The organization has sent 20 invitations within 24 hours.',
	},
	{
		id: 'withdrawInvitation',
		method: 'delete',
		path: `${INVITATIONS}/{invitationId}`,
		permission: 'manage_members',
		summary: 'Withdraws an open invitation.',
		status: 200,
		answer: 'MemberChanged',
	},
	{
		id: 'listReceivedInvitations',
		method: 'get',
		path: '/v1/invitations',
		permission: 'signed_in',
		summary: 'Open invitations for the verified e-mail address of the caller.',
		status: 200,
		answer: 'ReceivedInvitationPage',
	},
	{
		id: 'acceptInvitation',
		method: 'post',
		path: '/v1/invitations/{invitationId}/accept',
		permission: 'signed_in',
		summary: 'Makes the caller a member. Works once, for the invited address only.',
		status: 200,
		answer: 'InvitationAnswered',
	},
	{
		id: 'declineInvitation',
		method: 'post',
		path: '/v1/invitations/{invitationId}/decline',
		permission: 'signed_in',
		summary: 'Closes an invitation of the caller.',
		status: 200,
		answer: 'InvitationAnswered',
	},
	...AVATARS.flatMap(({ of, path, permission, whose }): Operation[] => [
		{
			id: `set${of}Avatar`,
			method: 'put',
			path,
			permission,
			summary: `Replaces the picture of ${whose}.`,
			body: 'AvatarUpload',
			status: 200,
			answer: 'Avatar',
			...(of === 'Client' ? { conflict: SYSTEM_CLIENT } : {}),
		},
		{
			id: `remove${of}Avatar`,
			method: 'delete',
			path,
			permission,
			summary: `Removes the picture of ${whose}.`,
			status: 200,
			answer: 'Avatar',
			...(of === 'Client' ? { conflict: SYSTEM_CLIENT } : {}),
		},
	]),
	{
		id: 'readAvatar',
		method: 'get',
		path: '/v1/avatars/{owner}/{name}',
		permission: 'signed_in',
		summary: 'A picture, by the value of an `avatar` field.',
		status: 200,
		answer: 'picture',
	},
];

const ERRORS = {
	400: 'The request does not match this document.',
	401: 'No valid access token, or a write without a second factor (RFC 9470); see `WWW-Authenticate`.',
	403: 'The token lacks the scope `admin`, or the administrator lacks the permission.',
	404: 'The realm or the resource does not exist, or the caller has nothing to do with it.',
	409: 'The state of the resource does not allow this.',
	413: 'The body is too large.',
	415: 'The body is not JSON.',
	429: 'The caller did this too often.',
} as const;
type ErrorStatus = keyof typeof ERRORS;

type Json = Readonly<Record<string, unknown>>;

/**
 * Requests are strict: an unknown field is refused. Answers may gain fields within v1 (ADR-0016),
 * so for them the document does not say that there are no others.
 */
function jsonSchema(schema: z.ZodType, io: 'input' | 'output'): Json {
	const result = z.toJSONSchema(schema, {
		io,
		override: ({ jsonSchema: node }) => {
			if (io === 'output') delete node.additionalProperties;
			// `format` says the same as Zod's page-long expressions for dates and UUIDs.
			if (node.format !== undefined) delete node.pattern;
		},
	});
	// OpenAPI 3.1 names the dialect for the whole document.
	return Object.fromEntries(Object.entries(result).filter(([key]) => key !== '$schema'));
}

const ref = (kind: 'schemas' | 'responses', name: string): Json => ({
	$ref: `#/components/${kind}/${name}`,
});
const json = (schema: Json): Json => ({ 'application/json': { schema } });

function parameters(operation: Operation): readonly Json[] {
	const inPath = Object.entries(PATH_PARAMETERS)
		.filter(([name]) => operation.path.includes(`{${name}}`))
		.map(([name, schema]) => ({
			name,
			in: 'path',
			required: true,
			schema: jsonSchema(schema, 'input'),
		}));
	const inQuery = Object.entries(operation.query?.shape ?? {}).map(([name, schema]) => ({
		name,
		in: 'query',
		required: false,
		schema: jsonSchema(schema as z.ZodType, 'input'),
	}));
	return [...inPath, ...inQuery];
}

function errorsOf(operation: Operation): readonly ErrorStatus[] {
	const object = operation.path.includes('{');
	const input = object || operation.body !== undefined || operation.query !== undefined;
	return [
		...(input ? ([400] as const) : []),
		401,
		403,
		...(object ? ([404] as const) : []),
		...(operation.conflict === undefined ? [] : ([409] as const)),
		...(operation.body === undefined ? [] : ([413, 415] as const)),
		...(operation.limit === undefined ? [] : ([429] as const)),
	];
}

const errorContent = (status: ErrorStatus): Json =>
	json({
		type: 'object',
		properties: { error: { type: 'string', const: errorBody(status).error } },
		required: ['error'],
	});

function describe(operation: Operation): Json {
	const errors = errorsOf(operation).map((status) => [
		String(status),
		status === 409 || status === 429
			? {
					description: status === 409 ? operation.conflict : operation.limit,
					content: errorContent(status),
				}
			: ref('responses', errorBody(status).error),
	]);
	return {
		operationId: operation.id,
		summary: operation.summary,
		'x-vrata-permission': operation.permission,
		parameters: parameters(operation),
		...(operation.body === undefined
			? {}
			: { requestBody: { required: true, content: json(ref('schemas', operation.body)) } }),
		responses: {
			[String(operation.status)]: {
				description: operation.summary,
				content:
					operation.answer === 'picture'
						? { 'image/*': {} }
						: json(ref('schemas', operation.answer)),
			},
			...(Object.fromEntries(errors) as Json),
		},
	};
}

export function openApiDocument(): Json {
	const paths: Record<string, Record<string, Json>> = {};
	for (const operation of OPERATIONS) {
		(paths[operation.path] ??= {})[operation.method] = describe(operation);
	}
	const requests = new Set(OPERATIONS.map((operation) => operation.body));
	const shared = ([400, 401, 403, 404, 413, 415] as const).map((status) => [
		errorBody(status).error,
		{ description: ERRORS[status], content: errorContent(status) },
	]);
	return {
		openapi: '3.1.1',
		info: {
			title: 'Vrata admin API',
			version: 'v1',
			description: [
				'Management API of Vrata, on the internal network only.',
				'Within v1 changes are additive (ADR-0016): ignore fields and values you do not know.',
				'`x-vrata-permission` is what an operation needs in the realm of its path: `read`, `write` or',
				'`manage_members`; `signed_in` is open to every active account. Whatever changes something also',
				'needs a second factor (`acr` = `vrata:loa:2`), and `manage_admins` in the realm `system`.',
			].join('\n'),
			license: { name: 'Apache-2.0', identifier: 'Apache-2.0' },
		},
		servers: [{ url: '/' }],
		security: [{ adminToken: [] }],
		paths,
		components: {
			securitySchemes: {
				adminToken: {
					type: 'http',
					scheme: 'bearer',
					bearerFormat: 'JWT',
					description:
						'Access token of the realm `system` with the scope `admin` and the audience `vrata-admin-api`.',
				},
			},
			responses: Object.fromEntries(shared) as Json,
			schemas: Object.fromEntries(
				Object.entries(SCHEMAS).map(([name, schema]) => [
					name,
					jsonSchema(schema, requests.has(name as SchemaName) ? 'input' : 'output'),
				]),
			),
		},
	};
}
