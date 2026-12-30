// SPDX-License-Identifier: Apache-2.0
import { pageQuery, userSearchQuery } from '@vrata/contracts/admin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpAdminApi } from './http';

const upstream = vi.fn<typeof fetch>();
const onUnauthorized = vi.fn(() => Promise.resolve());
const api = httpAdminApi({
	baseUrl: 'http://admin-api.internal:3001',
	accessToken: 'fake-access',
	onUnauthorized,
});
const answer = (status: number, body: unknown) => {
	upstream.mockResolvedValue(Response.json(body, { status }));
};
const me = {
	sub: 'admin-1',
	roles: ['viewer', 'admin'],
	permissions: ['read', 'write'],
	mfa: true,
};

beforeEach(() => {
	vi.resetAllMocks();
	vi.stubGlobal('fetch', upstream);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

const shop = (clientId: string) => ({
	clientId,
	name: 'Shop',
	type: 'public',
	firstParty: false,
	headless: false,
	verifyEmailUri: null,
	resetPasswordUri: null,
	redirectUris: [],
	postLogoutRedirectUris: [],
	grantTypes: ['authorization_code'],
	createdAt: '2027-01-01T00:00:00.000Z',
	updatedAt: '2027-01-01T00:00:00.000Z',
});

describe('httpAdminApi', () => {
	it('attaches the token, escapes the path and leaves out empty filters', async () => {
		answer(200, { items: [], next: null });
		await api.searchUsers('a/../b', userSearchQuery.parse({ email: 'a&b=c' }));
		const [url, init] = upstream.mock.calls[0] ?? [];
		const { pathname, searchParams } = new URL(url instanceof URL ? url : '');
		expect(pathname).toBe('/v1/realms/a%2F..%2Fb/users');
		expect(searchParams.get('email')).toBe('a&b=c');
		expect(searchParams.has('after')).toBe(false);
		expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fake-access');
	});

	it.each([
		[me, true],
		[{ ...me, permissions: ['read'] }, false],
		[{ ...me, mfa: false }, false],
	])('offers changes only with the permission and a second factor', async (body, canWrite) => {
		answer(200, body);
		await expect(api.me()).resolves.toEqual({
			subject: 'admin-1',
			canWrite,
			role: 'admin',
		});
	});

	it('names no role that it does not know', async () => {
		answer(200, { ...me, roles: ['auditor'] });
		await expect(api.me()).resolves.toMatchObject({ role: null });
	});

	it.each([
		[400, 'invalid_request'],
		[401, 'signed_out'],
		[403, 'forbidden'],
		[404, 'not_found'],
		[409, 'conflict'],
		[500, 'unavailable'],
		[302, 'unavailable'],
	])('turns status %i into %s', async (status, code) => {
		answer(status, { error: 'x', detail: 'internal' });
		await expect(api.getClient('default', 'shop')).rejects.toMatchObject({ code });
		expect(onUnauthorized).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
	});

	it('SEC-DATA-03: neither passes on nor logs an answer outside the contract', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		answer(200, { clientId: 'shop', secretHash: 'internal' });
		await expect(api.getClient('default', 'shop')).rejects.toMatchObject({
			code: 'unavailable',
		});
		expect(JSON.stringify(log.mock.calls)).not.toContain('internal');
	});

	it('reads the answers of a newer and of an older admin-api (ADR-0016)', async () => {
		const { headless, ...older } = shop('a');
		expect(headless).toBe(false);
		answer(201, {
			client: { ...older, headless: true, addedLater: 'x' },
			clientSecret: 'shown-once',
			alsoNew: 1,
		});
		const input = {
			clientId: 'a',
			name: 'Shop',
			type: 'confidential' as const,
			firstParty: false,
			redirectUris: ['https://shop.example.test/cb'],
			postLogoutRedirectUris: [],
			grantTypes: ['authorization_code' as const],
		};
		// Refusing it would lose the secret, which admin-api shows only once.
		expect(await api.createClient('default', input)).toEqual({
			client: { ...older, headless: true },
			clientSecret: 'shown-once',
		});
		answer(200, older);
		expect(await api.getClient('default', 'a')).toEqual({ ...older, headless: false });
	});

	it('reads all pages of the applications, as large as admin-api allows', async () => {
		upstream
			.mockResolvedValueOnce(Response.json({ items: [shop('a')], next: 'a' }))
			.mockResolvedValueOnce(Response.json({ items: [shop('b')], next: null }));
		const { items } = await api.listClients('default');
		expect(items.map(({ clientId }) => clientId)).toEqual(['a', 'b']);
		const queries = upstream.mock.calls.map(([url]) =>
			pageQuery.parse(
				Object.fromEntries(new URL(url instanceof URL ? url : '').searchParams),
			),
		);
		expect(queries).toEqual([{ limit: 100 }, { limit: 100, after: 'a' }]);
	});

	it('sends the switch and the pages of an own sign-in form to their own addresses', async () => {
		const sent = () => {
			const [url, init] = upstream.mock.lastCall ?? [];
			const { pathname } = new URL(url instanceof URL ? url : '');
			return [init?.method, pathname, init?.body];
		};
		answer(200, { ...shop('a'), headless: true });
		await expect(api.setClientHeadless('default', 'a', true)).resolves.toMatchObject({
			headless: true,
		});
		expect(sent()).toEqual([
			'PUT',
			'/v1/realms/default/clients/a/headless',
			'{"enabled":true}',
		]);
		answer(200, shop('a'));
		const pages = { verifyEmailUri: null, resetPasswordUri: 'https://shop.example.test/reset' };
		await api.setClientEmailLinks('default', 'a', pages);
		expect(sent()).toEqual([
			'PUT',
			'/v1/realms/default/clients/a/email-links',
			JSON.stringify(pages),
		]);
	});

	it('reads all organizations', async () => {
		const realm = (slug: string) => ({
			slug,
			displayName: slug,
			createdAt: '2027-01-01T00:00:00.000Z',
		});
		upstream
			.mockResolvedValueOnce(Response.json({ items: [realm('a')], next: 'a' }))
			.mockResolvedValueOnce(Response.json({ items: [realm('b')], next: null }));
		await expect(api.listRealms()).resolves.toEqual({
			items: [realm('a'), realm('b')],
			next: null,
		});
	});

	it('treats no answer as unavailable', async () => {
		upstream.mockRejectedValue(new TypeError('fetch failed'));
		await expect(api.me()).rejects.toMatchObject({ code: 'unavailable' });
	});
});
