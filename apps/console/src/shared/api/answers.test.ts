// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	auditEventResponse,
	clientCreatedResponse,
	clientResponse,
	clientSecretResponse,
	pageOf,
	userCommandResponse,
	userDetailsResponse,
	userResponse,
} from './answers';
import { callBff } from './call-bff';

const at = '2027-01-01T00:00:00.000Z';
const client = {
	clientId: 'shop',
	name: 'Shop',
	verifyEmailUri: 'https://shop.example.test/verify',
	resetPasswordUri: null,
	avatar: null,
	createdAt: at,
	updatedAt: at,
};
const user = {
	id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
	email: 'alice@example.test',
	emailVerified: true,
	displayName: null,
	avatar: null,
	status: 'active',
	createdAt: at,
	lastLoginAt: null,
};
const event = {
	id: '1',
	occurredAt: at,
	actorType: 'user',
	actorId: null,
	action: 'user.login',
	targetType: null,
	targetId: null,
	ip: null,
	userAgent: null,
	requestId: null,
	outcome: 'success',
	details: {},
};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('answers of a newer server (ADR-0016)', () => {
	it.each([
		['a client', clientResponse, client],
		['a new client', clientCreatedResponse, { client, clientSecret: 'shown-once' }],
		['a new secret', clientSecretResponse, { clientSecret: 'shown-once' }],
		['a user', userResponse, user],
		[
			'details of a user',
			userDetailsResponse,
			{ ...user, hasPassword: true, mfa: false, roles: [] },
		],
		['a finished command', userCommandResponse, { revoked: 2 }],
		['an audit event', auditEventResponse, event],
		['a page', pageOf(userResponse), { items: [user], next: null }],
	])('%s may have fields this version does not know', (_name, schema, known) => {
		expect(schema.parse({ ...known, addedLater: 'x' })).toEqual(known);
	});

	it('a page opened before an update still shows the secret of a new client', async () => {
		const answer = { client: { ...client, addedLater: 1 }, clientSecret: 'shown-once' };
		vi.stubGlobal('fetch', () => Promise.resolve(Response.json(answer)));
		const created = await callBff('/api/realms/default/clients', clientCreatedResponse);
		expect(created).toEqual({ client, clientSecret: 'shown-once' });
	});

	it('an older server, which knows nothing about pictures, is understood too', () => {
		const before: Partial<typeof client> = { ...client };
		delete before.avatar;
		const answer = { client: before, clientSecret: 'shown-once' };
		expect(clientCreatedResponse.parse(answer)).toEqual({ client, clientSecret: 'shown-once' });
	});

	it('still refuses an answer without a field it needs', () => {
		expect(clientSecretResponse.safeParse({ secret: 'x' }).success).toBe(false);
	});
});
