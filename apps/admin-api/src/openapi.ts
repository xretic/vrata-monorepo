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
	meResponse,
	pageOf,
	pageQuery,
	realmCreateRequest,
	realmPageQuery,
	roleListQuery,
	realmResponse,
	realmSlug,
	ownProfileRequest,
	realmUpdateRequest,
	receivedInvitationResponse,
	roleChangedResponse,
	roleCreateRequest,
	roleIdParam,
	roleOrderRequest,
	roleResponse,
	rolesUpdateRequest,
	roleUpdateRequest,
	userCommandResponse,
	userDetailsResponse,
	userIdParam,
	userPasswordRequest,
	userResponse,
	userSearchQuery,
	userUpdateRequest,
	weakPasswordResponse,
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
	OwnProfile: ownProfileRequest,
	Realm: realmResponse,
	RealmCreate: realmCreateRequest,
	RealmPage: pageOf(realmResponse),
	RealmUpdate: realmUpdateRequest,
	ReceivedInvitationPage: pageOf(receivedInvitationResponse),
	RoleChanged: roleChangedResponse,
	RoleCreate: roleCreateRequest,
	RoleOrder: roleOrderRequest,
	RolePage: pageOf(roleResponse),
	RoleUpdate: roleUpdateRequest,
	RolesUpdate: rolesUpdateRequest,
	User: userDetailsResponse,
	UserPage: pageOf(userResponse),
	UserPassword: userPasswordRequest,
	UserSessionsRevoked: userCommandResponse,
	UserUpdate: userUpdateRequest,
	WeakPassword: weakPasswordResponse,
} as const;
type SchemaName = keyof typeof SCHEMAS;

const PATH_PARAMETERS = {
	realm: realmSlug,
	clientId: clientIdParam,
	userId: userIdParam,
	invitationId: invitationIdParam,
	roleId: roleIdParam,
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
	/** The password can be refused with 422. */
	readonly checksPassword?: true;
	/** What 429 means here; absent if the operation has no limit. */
	readonly limit?: string;
}

const SYSTEM_CLIENT = 'The client of the console comes from the configuration of the installation.';
const CLIENTS = '/v1/realms/{realm}/clients';
const USERS = '/v1/realms/{realm}/users';
const ROLES = '/v1/realms/{realm}/roles';
const MEMBERS = '/v1/realms/{realm}/members';
const INVITATIONS = '/v1/realms/{realm}/invitations';
const AVATARS = [
	{
		of: 'Realm',
		path: '/v1/realms/{realm}/avatar',
		permission: 'manage_organization',
		whose: 'an organization',
	},
	{
		of: 'Client',
		path: `${CLIENTS}/{clientId}/avatar`,
		permission: 'manage_applications',
		whose: 'an application',
	},
	{ of: 'User', path: `${USERS}/{userId}/avatar`, permission: 'manage_users', whose: 'a user' },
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
		permission: 'manage_applications',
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
		permission: 'manage_applications',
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
		permission: 'manage_applications',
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
		permission: 'view_users',
		summary: 'Users of a realm, optionally by the beginning of the e-mail address.',
		query: userSearchQuery,
		status: 200,
		answer: 'UserPage',
	},
	{
		id: 'getUser',
		method: 'get',
		path: `${USERS}/{userId}`,
		permission: 'view_users',
		summary: 'One user.',
		status: 200,
		answer: 'User',
	},
	{
		id: 'disableUser',
		method: 'post',
		path: `${USERS}/{userId}/disable`,
		permission: 'manage_users',
		summary: 'Disables a user and ends all their sessions, grants and tokens.',
		status: 200,
		answer: 'UserSessionsRevoked',
		conflict: 'Administrators cannot disable themselves.',
	},
	{
		id: 'enableUser',
		method: 'post',
		path: `${USERS}/{userId}/enable`,
		permission: 'manage_users',
		summary: 'Enables a disabled user.',
		status: 200,
		answer: 'UserSessionsRevoked',
	},
	{
		id: 'revokeUserSessions',
		method: 'post',
		path: `${USERS}/{userId}/revoke-sessions`,
		permission: 'manage_users',
		summary: 'Ends all sessions, grants and tokens of a user.',
		status: 200,
		answer: 'UserSessionsRevoked',
	},
	{
		id: 'queryAudit',
		method: 'get',
		path: '/v1/realms/{realm}/audit',
		permission: 'view_audit',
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
		summary: 'People who work in an organization, with their roles.',
		query: memberPageQuery,
		status: 200,
		answer: 'MemberPage',
	},
	{
		id: 'updateMember',
		method: 'put',
		path: `${MEMBERS}/{userId}`,
		permission: 'manage_members',
		summary: 'Replaces the roles of a member. Only roles and people below the caller.',
		body: 'RolesUpdate',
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
	{
		id: 'updateMe',
		method: 'put',
		path: '/v1/me',
		permission: 'signed_in',
		summary: 'Changes the name of the caller.',
		body: 'OwnProfile',
		status: 200,
		answer: 'Me',
	},
	{
		id: 'updateRealm',
		method: 'put',
		path: '/v1/realms/{realm}',
		permission: 'manage_organization',
		summary:
			'Changes the name of an organization, the language of its e-mails and registration.',
		body: 'RealmUpdate',
		status: 200,
		answer: 'Realm',
	},
	{
		id: 'updateUser',
		method: 'put',
		path: `${USERS}/{userId}`,
		permission: 'manage_users',
		summary:
			'Changes the name and, if it is given, the address of a user. Another address needs `manage_credentials` and signs them out; in the realm `system` it is refused.',
		body: 'UserUpdate',
		status: 200,
		answer: 'User',
		conflict: 'The address belongs to another user.',
	},
	{
		id: 'setUserPassword',
		method: 'put',
		path: `${USERS}/{userId}/password`,
		permission: 'manage_credentials',
		summary: 'Sets the password of a user, signs them out and tells them by e-mail.',
		body: 'UserPassword',
		status: 200,
		answer: 'UserSessionsRevoked',
		checksPassword: true,
	},
	{
		id: 'removeUserFactors',
		method: 'delete',
		path: `${USERS}/{userId}/mfa`,
		permission: 'manage_credentials',
		summary: 'Removes the authenticator app of a user and signs them out.',
		status: 200,
		answer: 'UserSessionsRevoked',
	},
	{
		id: 'setUserRoles',
		method: 'put',
		path: `${USERS}/{userId}/roles`,
		permission: 'manage_users',
		summary: 'Replaces the roles of a user, which the site reads from the claim `roles`.',
		body: 'RolesUpdate',
		status: 200,
		answer: 'MemberChanged',
	},
	{
		id: 'listRoles',
		method: 'get',
		path: ROLES,
		permission: 'read',
		summary: 'Roles and groups of roles of an organization, from the strongest.',
		query: roleListQuery,
		status: 200,
		answer: 'RolePage',
	},
	{
		id: 'createRole',
		method: 'post',
		path: ROLES,
		permission: 'manage_roles',
		summary: 'Creates a role or a group of roles at the bottom.',
		body: 'RoleCreate',
		status: 201,
		answer: 'RoleChanged',
		conflict: 'The name is taken, or there are 100 already.',
	},
	{
		id: 'updateRole',
		method: 'put',
		path: `${ROLES}/{roleId}`,
		permission: 'manage_roles',
		summary: 'Changes a role below the caller, with permissions that the caller has.',
		body: 'RoleUpdate',
		status: 200,
		answer: 'RoleChanged',
		conflict: 'The name is taken, or it is the role of the owner.',
	},
	{
		id: 'deleteRole',
		method: 'delete',
		path: `${ROLES}/{roleId}`,
		permission: 'manage_roles',
		summary: 'Deletes a role below the caller. What was inside moves to where it was.',
		status: 200,
		answer: 'RoleChanged',
		conflict: 'It is the role of the owner.',
	},
	{
		id: 'arrangeRoles',
		method: 'put',
		path: '/v1/realms/{realm}/role-order',
		permission: 'manage_roles',
		summary: 'Puts the roles and groups below the caller in another order, or into each other.',
		body: 'RoleOrder',
		status: 200,
		answer: 'RoleChanged',
		conflict: 'The list is not the stored one any more, or puts a role inside itself.',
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
	503: 'Too many such requests at once; try again.',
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
			...(operation.checksPassword === undefined
				? {}
				: {
						'422': {
							description: 'The password is too short, too long or a common one.',
							content: json(ref('schemas', 'WeakPassword')),
						},
						'503': ref('responses', errorBody(503).error),
					}),
		},
	};
}

export function openApiDocument(): Json {
	const paths: Record<string, Record<string, Json>> = {};
	for (const operation of OPERATIONS) {
		(paths[operation.path] ??= {})[operation.method] = describe(operation);
	}
	const requests = new Set(OPERATIONS.map((operation) => operation.body));
	const shared = ([400, 401, 403, 404, 413, 415, 503] as const).map((status) => [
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
				'`x-vrata-permission` is what an operation needs in the realm of its path: `read` for everybody in the',
				'team, or a permission of one of their roles; `signed_in` is open to every active account. Whatever',
				'changes something also needs a second factor (`acr` = `vrata:loa:2`), and `manage_admins` in the realm',
				'`system`.',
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
