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
	permissions: ['read', 'write', 'create_realms'],
	mfa: true,
	account: null,
};

beforeEach(() => {
	vi.resetAllMocks();
	vi.stubGlobal('fetch', upstream);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

const PAGES = {
	verifyEmailUri: 'https://shop.example.test/verify',
	resetPasswordUri: 'https://shop.example.test/reset',
};
const shop = (clientId: string) => ({
	clientId,
	name: 'Shop',
	...PAGES,

	avatar: null,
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
	])(
		'offers a new organization only with the permission and a second factor',
		async (body, may) => {
			answer(200, body);
			await expect(api.me()).resolves.toEqual({
				subject: 'admin-1',
				mfa: body.mfa,
				canCreateRealms: may,
				role: 'admin',
				account: null,
			});
		},
	);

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
		[422, 'weak_password'],
		[429, 'too_many'],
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

	it('reads the answers of a newer admin-api (ADR-0016)', async () => {
		answer(201, {
			client: { ...shop('a'), addedLater: 'x' },
			clientSecret: 'shown-once',
			alsoNew: 1,
		});
		// Refusing it would lose the secret, which admin-api shows only once.
		const input = { clientId: 'a', name: 'Shop', ...PAGES };
		expect(await api.createClient('default', input)).toEqual({
			client: shop('a'),
			clientSecret: 'shown-once',
		});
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

	it('reads all organizations', async () => {
		const realm = (slug: string) => ({
			slug,
			displayName: slug,
			avatar: null,
			createdAt: '2027-01-01T00:00:00.000Z',
			roles: null,
			locale: 'en' as const,
			registrationEnabled: true,
			permissions: ['read'],
			rolePermissions: [],
		});
		upstream
			.mockResolvedValueOnce(Response.json({ items: [realm('a')], next: 'a' }))
			.mockResolvedValueOnce(Response.json({ items: [realm('b')], next: null }));
		await expect(api.listRealms()).resolves.toEqual({
			items: [realm('a')],
			next: 'a',
		});
		await expect(api.listRealms('a')).resolves.toMatchObject({ next: null });
		expect(upstream.mock.lastCall?.[0]).toMatchObject({ search: '?limit=100&after=a' });
	});

	it('SEC-FILE-01: passes on a picture, and nothing that only came instead of one', async () => {
		const file = (type: string) =>
			new Response(new Uint8Array([1, 2]), { headers: { 'content-type': type } });
		upstream.mockResolvedValueOnce(file('image/webp'));
		const picture = await api.readAvatar('default', 'a.webp');
		expect([picture.type, picture.bytes.byteLength]).toEqual(['image/webp', 2]);
		expect(upstream.mock.lastCall?.[0]).toMatchObject({
			pathname: '/v1/avatars/default/a.webp',
		});
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		for (const type of ['text/html', 'image/svg+xml', 'application/json']) {
			upstream.mockResolvedValueOnce(file(type));
			await expect(api.readAvatar('default', 'a.webp')).rejects.toMatchObject({
				code: 'unavailable',
			});
		}
	});

	it.each([
		[{ type: 'me' }, '/v1/me/avatar'],
		[{ type: 'realm', realm: 'acme' }, '/v1/realms/acme/avatar'],
		[{ type: 'client', realm: 'acme', id: 'shop' }, '/v1/realms/acme/clients/shop/avatar'],
		[{ type: 'user', realm: 'acme', id: 'u-1' }, '/v1/realms/acme/users/u-1/avatar'],
	] as const)('sends the picture of %o to its own address', async (owner, pathname) => {
		upstream.mockImplementation(() => Promise.resolve(Response.json({ avatar: null })));
		await api.setAvatar(owner, 'AAAA');
		await api.setAvatar(owner, null);
		const sent = upstream.mock.calls.map(([url, init]) => [
			url instanceof URL ? url.pathname : '',
			init?.method,
			init?.body,
		]);
		expect(sent).toEqual([
			[pathname, 'PUT', '{"image":"AAAA"}'],
			[pathname, 'DELETE', undefined],
		]);
	});

	it('treats no answer as unavailable', async () => {
		upstream.mockRejectedValue(new TypeError('fetch failed'));
		await expect(api.me()).rejects.toMatchObject({ code: 'unavailable' });
	});
});
