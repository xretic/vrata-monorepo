// SPDX-License-Identifier: Apache-2.0
// The OpenAPI 3.1 document of the v1 API (B1.20, ADR-0016), generated from the Zod contracts that
// the controllers use. `openapi.test.ts` compares the list below with the real routes and keeps
// `apps/admin-api/openapi.json` up to date, so every change of the API is visible in review.

import {
	auditEventResponse,
	auditQuery,
	capabilitiesResponse,
	clientCreatedResponse,
	clientCreateRequest,
	clientEmailLinksRequest,
	clientHeadlessRequest,
	clientIdParam,
	clientResponse,
	clientSecretResponse,
	clientUpdateRequest,
	meResponse,
	pageOf,
	pageQuery,
	realmCreateRequest,
	realmPageQuery,
	realmResponse,
	realmSlug,
	userCommandResponse,
	userDetailsResponse,
	userIdParam,
	userResponse,
	userSearchQuery,
} from '@vrata/contracts/admin';
import { realmBrandingRequest, realmBrandingResponse } from '@vrata/contracts/branding';
import { errorBody } from '@vrata/server';
import { z } from 'zod';
import type { Permission } from './auth/permissions.js';

const SCHEMAS = {
	AuditPage: pageOf(auditEventResponse),
	Capabilities: capabilitiesResponse,
	Client: clientResponse,
	ClientCreate: clientCreateRequest,
	ClientCreated: clientCreatedResponse,
	ClientEmailLinks: clientEmailLinksRequest,
	ClientHeadless: clientHeadlessRequest,
	ClientPage: pageOf(clientResponse),
	ClientSecret: clientSecretResponse,
	ClientUpdate: clientUpdateRequest,
	Me: meResponse,
	Realm: realmResponse,
	RealmBranding: realmBrandingResponse,
	RealmBrandingUpdate: realmBrandingRequest,
	RealmCreate: realmCreateRequest,
	RealmPage: pageOf(realmResponse),
	User: userDetailsResponse,
	UserPage: pageOf(userResponse),
	UserSessionsRevoked: userCommandResponse,
} as const;
type SchemaName = keyof typeof SCHEMAS;

const PATH_PARAMETERS = { realm: realmSlug, clientId: clientIdParam, userId: userIdParam } as const;

interface Operation {
	readonly id: string;
	readonly method: 'get' | 'post' | 'put';
	readonly path: string;
	readonly permission: Permission;
	readonly summary: string;
	readonly query?: z.ZodObject;
	readonly body?: SchemaName;
	readonly status: 200 | 201;
	readonly answer: SchemaName;
	/** What 409 means here; absent if the operation has no conflict. */
	readonly conflict?: string;
}

const CLIENTS = '/v1/realms/{realm}/clients';
const USERS = '/v1/realms/{realm}/users';

export const OPERATIONS: readonly Operation[] = [
	{
		id: 'getMe',
		method: 'get',
		path: '/v1/me',
		permission: 'read',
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
		permission: 'read',
		summary: 'Realms (organizations) of this installation.',
		query: realmPageQuery,
		status: 200,
		answer: 'RealmPage',
	},
	{
		id: 'createRealm',
		method: 'post',
		path: '/v1/realms',
		permission: 'write',
		summary: 'Creates a realm (organization) with its own users, clients, keys and issuer.',
		body: 'RealmCreate',
		status: 201,
		answer: 'Realm',
		conflict: 'The slug is taken.',
	},
	{
		id: 'getRealmBranding',
		method: 'get',
		path: '/v1/realms/{realm}/branding',
		permission: 'read',
		summary:
			'Logo and main colour of the sign-in pages of a realm; null means the look of Vrata.',
		status: 200,
		answer: 'RealmBranding',
	},
	{
		id: 'setRealmBranding',
		method: 'put',
		path: '/v1/realms/{realm}/branding',
		permission: 'write',
		summary: 'Replaces logo and main colour. The sign-in pages follow within a minute.',
		body: 'RealmBrandingUpdate',
		status: 200,
		answer: 'RealmBranding',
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
			'Creates a client. The secret of a confidential client is shown only in this answer.',
		body: 'ClientCreate',
		status: 201,
		answer: 'ClientCreated',
		conflict: 'The client ID is taken (client IDs are unique across realms).',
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
		summary: 'Replaces name, redirect URIs and grant types. Type and secret stay.',
		body: 'ClientUpdate',
		status: 200,
		answer: 'Client',
	},
	{
		id: 'setClientHeadless',
		method: 'put',
		path: `${CLIENTS}/{clientId}/headless`,
		permission: 'write',
		summary:
			"Turns the headless sign-in API on or off for a client: the site's backend sends its users' passwords.",
		body: 'ClientHeadless',
		status: 200,
		answer: 'Client',
		conflict: 'A public client, or a client of the realm `system`, cannot use it.',
	},
	{
		id: 'setClientEmailLinks',
		method: 'put',
		path: `${CLIENTS}/{clientId}/email-links`,
		permission: 'write',
		summary:
			'Sets the pages of a site that links in e-mails lead to when it uses the headless API; null means our own page. ' +
			'The pages receive one-time tokens in the URL fragment.',
		body: 'ClientEmailLinks',
		status: 200,
		answer: 'Client',
		conflict: 'A public client, or a client of the realm `system`, cannot have them.',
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
		conflict: 'A public client has no secret.',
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
];

const ERRORS = {
	400: 'The request does not match this document.',
	401: 'No valid access token, or a write without a second factor (RFC 9470); see `WWW-Authenticate`.',
	403: 'The token lacks the scope `admin`, or the administrator lacks the permission.',
	404: 'The realm or the resource does not exist.',
	409: 'The state of the resource does not allow this.',
	413: 'The body is too large.',
	415: 'The body is not JSON.',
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
	const realm = operation.path.includes('{realm}');
	const input = realm || operation.body !== undefined || operation.query !== undefined;
	return [
		...(input ? ([400] as const) : []),
		401,
		403,
		...(realm ? ([404] as const) : []),
		...(operation.conflict === undefined ? [] : ([409] as const)),
		...(operation.body === undefined ? [] : ([413, 415] as const)),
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
		status === 409
			? { description: operation.conflict, content: errorContent(409) }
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
				content: json(ref('schemas', operation.answer)),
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
				'`x-vrata-permission` is what an operation needs: `read`, or `write`, which also needs a',
				'second factor (`acr` = `vrata:loa:2`). Writes in the realm `system` need `manage_admins`.',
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
