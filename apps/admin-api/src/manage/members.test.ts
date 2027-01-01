// SPDX-License-Identifier: Apache-2.0
// B1.34, ADR-0024: what somebody who is not an operator can reach over HTTP. The real guard and token checks, an
// in-memory storage fake (storage itself is tested against PGlite in @vrata/db).
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
	invitationResponse,
	memberResponse,
	pageOf,
	realmResponse,
	receivedInvitationResponse,
} from '@vrata/contracts/admin';
import type { AdminAccess, AdminRole } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_ID, ISSUER, testKey } from '../auth/test-tokens.js';
import { createAdminTokenVerifier } from '../auth/token.js';
import { createAdminApiApp } from '../bootstrap.js';
import { OPERATIONS } from '../openapi.js';
import { fakeServices, INVITATION_ID, LAST_OWNER_ID, REALM_ID, USER_ID } from './test-services.js';

/** The caller: roles as an operator, and one organization with a role in it. */
let operator: readonly AdminRole[] = [];
let member: { readonly realm: string; readonly role: AdminRole } | undefined;
let active = true;
let emailVerified = true;
let key: Awaited<ReturnType<typeof testKey>>;
let fake: ReturnType<typeof fakeServices>;
let app: NestFastifyApplication;
let closed: NestFastifyApplication;
let token: string;

const findAccess = (_id: string, realm?: string): Promise<AdminAccess | undefined> => {
	if (!active) return Promise.resolve(undefined);
	return Promise.resolve({
		roles: operator,
		emailVerified,
		...(member !== undefined && member.realm === realm ? { member: member.role } : {}),
	});
};

beforeAll(async () => {
	key = await testKey();
	fake = fakeServices();
	const verify = createAdminTokenVerifier({
		issuer: ISSUER,
		loadKeys: () => Promise.resolve([key.publicJwk]),
	});
	const start = async (openRegistration: boolean) =>
		(
			await createAdminApiApp(
				createLogger({ service: 'admin-api-test', level: 'silent' }),
				{ extensions: [] },
				{ auth: { verify, findAccess, openRegistration }, services: fake.services },
			)
		).app;
	[app, closed] = await Promise.all([start(true), start(false)]);
	token = await key.sign();
}, 30_000);

afterAll(async () => {
	await Promise.all([app.close(), closed.close()]);
});

beforeEach(() => {
	operator = [];
	member = { realm: 'acme', role: 'owner' };
	active = true;
	emailVerified = true;
	fake.calls.length = 0;
});

function call(
	method: 'GET' | 'POST' | 'PUT' | 'DELETE',
	url: string,
	options: { body?: object; bearer?: string; from?: NestFastifyApplication } = {},
) {
	return (options.from ?? app)
		.getHttpAdapter()
		.getInstance()
		.inject({
			method,
			url: `/v1/${url}`,
			headers: { authorization: `Bearer ${options.bearer ?? token}` },
			...(options.body === undefined ? {} : { payload: options.body }),
		});
}
const status = async (...request: Parameters<typeof call>) => (await call(...request)).statusCode;

const perRealm = OPERATIONS.filter(({ path }) => path.includes('{realm}'));
const address = (path: string, realm: string) =>
	path
		.replace('/v1/', '')
		.replace('{realm}', realm)
		.replace('{clientId}', 'shop')
		.replace('{userId}', USER_ID)
		.replace('{invitationId}', INVITATION_ID);

describe('SEC-ORG-01: somebody else’s organization', () => {
	it.each(perRealm.map(({ method, path }) => [method, path] as const))(
		'%s %s answers like for one that does not exist, and touches nothing',
		async (method, path) => {
			for (const role of ['owner', 'viewer'] as const) {
				member = { realm: 'acme', role };
				const verb = method.toUpperCase() as 'GET';
				const answers = [];
				for (const realm of ['other', 'nowhere', 'system', 'SYSTEM', 'Bad_Slug', '%00']) {
					const response = await call(verb, address(path, realm), {
						...(method === 'get' ? {} : { body: {} }),
					});
					answers.push([response.statusCode, response.json<unknown>()]);
				}
				expect(answers).toEqual(answers.map(() => [404, { error: 'not_found' }]));
			}
			expect(fake.calls).toEqual([]);
		},
	);

	it('lets an operator in everywhere, with their own permissions', async () => {
		member = undefined;
		operator = ['viewer'];
		expect(await status('GET', 'realms/other/members')).toBe(200);
		expect(await status('GET', 'realms/other/invitations')).toBe(403);
		operator = ['admin'];
		expect(await status('DELETE', `realms/other/members/${USER_ID}`)).toBe(403);
		operator = ['owner'];
		expect(await status('DELETE', `realms/other/members/${USER_ID}`)).toBe(200);
	});

	it('a disabled account can do nothing, not even list its own', async () => {
		active = false;
		for (const path of ['me', 'realms', 'invitations', 'realms/acme/members'])
			expect(await status('GET', path)).toBe(403);
		expect(await status('POST', `invitations/${INVITATION_ID}/accept`)).toBe(403);
	});

	it('the system realm has no members, for operators too', async () => {
		operator = ['owner'];
		expect(await status('GET', 'realms/system/members')).toBe(404);
		const body = { email: 'eve@example.test', role: 'owner' };
		expect(await status('POST', 'realms/system/invitations', { body })).toBe(404);
		expect(fake.calls).toEqual([]);
	});
});

describe('SEC-ORG-01: roles in an organization', () => {
	const shop = {
		clientId: 'shop',
		name: 'Shop',
		verifyEmailUri: 'https://shop.example.test/verify',
		resetPasswordUri: 'https://shop.example.test/reset',
	};
	const invitation = { email: 'bob@example.test', role: 'viewer' };

	it.each([
		['viewer', [200, 403, 403, 403, 403]],
		['admin', [200, 201, 403, 403, 403]],
		['owner', [200, 201, 200, 201, 200]],
	] as const)('%s: read, write, see and send invitations, remove', async (role, expected) => {
		member = { realm: 'acme', role };
		const body = { ...shop, clientId: `shop-${role}` };
		expect([
			await status('GET', 'realms/acme/users'),
			await status('POST', 'realms/acme/clients', { body }),
			await status('GET', 'realms/acme/invitations'),
			await status('POST', 'realms/acme/invitations', { body: invitation }),
			await status('DELETE', `realms/acme/members/${USER_ID}`),
		]).toEqual(expected);
	});

	it('SEC-AUTH-11: whatever changes something needs the second factor', async () => {
		const bearer = await key.sign({ acr: 'vrata:loa:1', amr: ['pwd'] });
		const body = { slug: 'beta', displayName: 'Beta', registrationEnabled: true };
		expect(await status('POST', 'realms', { body, bearer })).toBe(401);
		expect(await status('POST', 'realms/acme/leave', { bearer })).toBe(401);
		expect(await status('POST', `invitations/${INVITATION_ID}/accept`, { bearer })).toBe(401);
		expect(await status('PUT', `realms/acme/members/${USER_ID}`, { bearer })).toBe(401);
		expect(fake.calls).toEqual([]);
	});
});

describe('/v1/realms for people', () => {
	const beta = { slug: 'beta', displayName: 'Beta', registrationEnabled: true };

	it('SEC-ORG-01: asks storage for the realms of the caller only', async () => {
		await call('GET', 'realms');
		expect(fake.calls.at(-1)?.args).toEqual([
			{ limit: 51, memberId: ADMIN_ID, onlyTheirs: true },
		]);
		operator = ['viewer'];
		await call('GET', 'realms');
		expect(fake.calls.at(-1)?.args).toMatchObject([{ onlyTheirs: false }]);
	});

	it('SEC-ORG-01: reads one, asked for the caller', async () => {
		await call('POST', 'realms', { body: { ...beta, slug: 'mine' } });
		member = { realm: 'mine', role: 'owner' };
		const answer = await call('GET', 'realms/mine');
		expect(realmResponse.parse(answer.json())).toMatchObject({ slug: 'mine', role: 'owner' });
		expect(fake.calls.at(-1)?.args).toEqual([
			{ limit: 1, slug: 'mine', memberId: ADMIN_ID, onlyTheirs: true },
		]);
		operator = ['viewer'];
		expect(await status('GET', 'realms/nowhere')).toBe(404);
	});

	it('creates up to a limit, and says what the caller may do there', async () => {
		const created = await call('POST', 'realms', { body: beta });
		expect(created.statusCode).toBe(201);
		expect(created.json()).toMatchObject({
			slug: 'beta',
			role: 'owner',
			permissions: ['read', 'write', 'manage_members'],
		});
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'createRealm',
			args: [{ slug: 'beta' }, 3],
			actor: { adminId: ADMIN_ID },
		});
		expect(await status('POST', 'realms', { body: { ...beta, slug: 'one-too-many' } })).toBe(
			429,
		);
	});

	it('SEC-ORG-03: only operators create when registration is by invitation', async () => {
		const body = { ...beta, slug: 'gamma' };
		expect(await status('POST', 'realms', { body, from: closed })).toBe(403);
		expect((await call('GET', 'me', { from: closed })).json()).toMatchObject({
			permissions: [],
		});
		expect((await call('GET', 'me')).json()).toMatchObject({
			roles: [],
			permissions: ['create_realms'],
		});
		operator = ['viewer'];
		expect(await status('POST', 'realms', { body, from: closed })).toBe(403);
		operator = ['admin'];
		expect(await status('POST', 'realms', { body, from: closed })).toBe(201);
	});

	it('SEC-ORG-03: a person whose address is not confirmed creates none, where everybody may', async () => {
		const body = { ...beta, slug: 'delta' };
		emailVerified = false;
		expect(await status('POST', 'realms', { body })).toBe(403);
		expect(fake.calls).toEqual([]);
		expect((await call('GET', 'me')).json()).toMatchObject({ permissions: [] });
		operator = ['viewer'];
		expect(await status('POST', 'realms', { body })).toBe(403);
		// Whoever runs the server was let in by another operator.
		operator = ['admin'];
		expect(await status('POST', 'realms', { body })).toBe(201);
	});
});

describe('members', () => {
	it('lists, changes and removes them', async () => {
		const list = await call('GET', 'realms/acme/members');
		expect(pageOf(memberResponse).parse(list.json())).toMatchObject({
			items: [{ userId: USER_ID, role: 'admin' }],
			next: null,
		});
		const them = `realms/acme/members/${USER_ID}`;
		expect((await call('PUT', them, { body: { role: 'viewer' } })).json()).toEqual({
			result: 'done',
		});
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'setMemberRole',
			args: [REALM_ID, USER_ID, 'viewer'],
			actor: { adminId: ADMIN_ID },
		});
		expect(await status('PUT', them, { body: { role: 'god' } })).toBe(400);
		expect(await status('DELETE', `realms/acme/members/${LAST_OWNER_ID}`)).toBe(409);
		expect(await status('DELETE', `realms/acme/members/${REALM_ID}`)).toBe(404);
		expect(await status('DELETE', 'realms/acme/members/not-a-uuid')).toBe(400);
	});

	it('anybody may leave, as themselves', async () => {
		member = { realm: 'acme', role: 'viewer' };
		await call('POST', 'realms/acme/leave');
		expect(fake.calls.at(-1)).toMatchObject({
			method: 'removeMember',
			args: [REALM_ID, ADMIN_ID],
			actor: { adminId: ADMIN_ID },
		});
	});
});

describe('invitations', () => {
	const invite = (body: object) => call('POST', 'realms/acme/invitations', { body });

	it('are sent, listed and withdrawn by an owner', async () => {
		const sent = await invite({ email: ' bob@example.test ', role: 'admin' });
		expect(sent.statusCode).toBe(201);
		expect(invitationResponse.parse(sent.json())).toMatchObject({
			email: 'bob@example.test',
			role: 'admin',
		});
		const list = await call('GET', 'realms/acme/invitations');
		expect(pageOf(invitationResponse).parse(list.json()).items).toHaveLength(1);
		expect(await status('DELETE', `realms/acme/invitations/${INVITATION_ID}`)).toBe(200);
		expect(await status('DELETE', `realms/acme/invitations/${USER_ID}`)).toBe(404);
	});

	it('are refused for a member, over the limit and with a wrong body', async () => {
		const of = async (body: object) => (await invite(body)).statusCode;
		expect(await of({ email: 'member@example.test', role: 'viewer' })).toBe(409);
		expect(await of({ email: 'many@example.test', role: 'viewer' })).toBe(429);
		// Allowed by the guard, and removed before the request got its turn.
		expect(await of({ email: 'late@example.test', role: 'viewer' })).toBe(403);
		for (const body of [
			{ email: 'nobody', role: 'viewer' },
			{ email: 'bob@example.test', role: 'operator' },
			{ email: 'bob@example.test' },
			{ email: 'bob@example.test', role: 'viewer', realm: 'other' },
		])
			expect(await of(body)).toBe(400);
	});

	it('SEC-ORG-02: the invited person sees and answers them, as themselves', async () => {
		member = undefined;
		const mine = await call('GET', 'invitations');
		expect(pageOf(receivedInvitationResponse).parse(mine.json()).items).toMatchObject([
			{ id: INVITATION_ID, realm: { slug: 'acme', displayName: 'Acme' } },
		]);
		expect(fake.calls.at(-1)?.args).toEqual([ADMIN_ID]);
		expect((await call('POST', `invitations/${INVITATION_ID}/accept`)).json()).toEqual({
			realm: 'acme',
		});
		expect(fake.calls.at(-1)).toMatchObject({
			args: [INVITATION_ID, 'accepted'],
			actor: { adminId: ADMIN_ID },
		});
		await call('POST', `invitations/${INVITATION_ID}/decline`);
		expect(fake.calls.at(-1)?.args).toEqual([INVITATION_ID, 'declined']);
		expect(await status('POST', `invitations/${USER_ID}/accept`)).toBe(404);
		expect(await status('POST', 'invitations/x/accept')).toBe(400);
	});
});
