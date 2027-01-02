// SPDX-License-Identifier: Apache-2.0
import { auditQuery } from '@vrata/contracts/admin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Access } from '../auth/sessions';
import { getAdminApi, openPage, openRealm } from './index';

const auth = vi.hoisted(() => ({
	getAccess: vi.fn<() => Promise<Access>>(),
	dropSession: vi.fn(() => Promise.resolve()),
	redirectToSignIn: vi.fn(() => Promise.reject(new Error('to sign-in'))),
}));
vi.mock('../auth', () => auth);
vi.mock('next/navigation', () => ({
	notFound: () => {
		throw new Error('404');
	},
	redirect: (path: string) => {
		throw new Error(`to ${path}`);
	},
}));
const upstream = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.stubGlobal('fetch', upstream);
	vi.stubEnv('VRATA_ENV', undefined);
	auth.getAccess.mockResolvedValue({ state: 'signed-out' });
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe('getAdminApi', () => {
	it.each(['production', 'test'])(
		'SEC-SESS-04: refuses in %s without a session',
		async (mode) => {
			vi.stubEnv('NODE_ENV', mode);
			await expect(getAdminApi()).rejects.toMatchObject({ code: 'signed_out' });
			auth.getAccess.mockResolvedValue({ state: 'unavailable' });
			await expect(getAdminApi()).rejects.toMatchObject({ code: 'unavailable' });
		},
	);

	it('has no sample data in development once an environment is configured', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		vi.stubEnv('VRATA_ENV', 'development');
		await expect(getAdminApi()).rejects.toMatchObject({ code: 'signed_out' });
	});

	it('gives sample data in development, with the errors of the real API', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const api = await getAdminApi();
		await expect(api.getClient('default', 'missing')).rejects.toMatchObject({
			code: 'not_found',
		});
		await expect(api.listClients('missing')).rejects.toMatchObject({ code: 'not_found' });
		await expect(api.rotateSecret('system', 'console')).rejects.toMatchObject({
			code: 'conflict',
		});

		const first = await api.queryAudit('default', auditQuery.parse({ limit: 4 }));
		const second = await api.queryAudit(
			'default',
			auditQuery.parse({ limit: 4, before: first.next ?? undefined }),
		);
		const times = [...first.items, ...second.items].map(({ occurredAt }) => occurredAt);
		expect(times).toEqual(times.toSorted().reverse());
		expect(new Set(times).size).toBe(8);
	});
});

describe('openRealm', () => {
	it('SEC-ORG-01: an organization of somebody else does not exist; rights come from its own list', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		await expect(openRealm('somebody-elses')).rejects.toThrow('404');
		await expect(openRealm('system')).resolves.toMatchObject({
			realm: {
				roles: null,
				rights: expect.not.arrayContaining(['manage_members']) as unknown,
			},
		});
		await expect(openRealm('default')).resolves.toMatchObject({
			realm: {
				roles: [{ name: 'Owner' }],
				rights: expect.arrayContaining(['manage_members', 'manage_roles']) as unknown,
			},
		});
	});

	it('SEC-ORG-01: the sample data keeps an owner too', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const api = await getAdminApi();
		await expect(api.leaveRealm('default')).rejects.toMatchObject({ code: 'conflict' });
	});
});

describe('openPage', () => {
	it('sends a visitor without a session to sign in', async () => {
		await expect(openPage()).rejects.toThrow('to sign-in');
	});

	it.each([
		[403, 'to /auth/no-access'],
		[401, 'to /auth/failed'],
	])('answers %i from admin-api with a page, not with another sign-in', async (status, page) => {
		vi.stubEnv('VRATA_ENV', 'test');
		for (const [name, value] of Object.entries({
			VRATA_PUBLIC_AUTH_URL: 'https://localhost:3400',
			VRATA_PUBLIC_CONSOLE_URL: 'https://localhost:3401',
			VRATA_ADMIN_API_URL: 'http://localhost:3001',
			VRATA_CONSOLE_CLIENT_SECRET: 'fake-client-secret-for-unit-tests-only',
			VRATA_CONSOLE_SESSION_KEY: Buffer.from('fake-session-key-for-unit-tests!').toString(
				'base64',
			),
			VRATA_VALKEY_URL: 'redis://localhost:6379',
			VRATA_VALKEY_USER: 'vrata',
			VRATA_VALKEY_PASSWORD: 'fake-valkey-password-for-tests',
		})) {
			vi.stubEnv(name, value);
		}
		auth.getAccess.mockResolvedValue({
			state: 'active',
			id: 'a'.repeat(43),
			subject: 'admin-1',
			accessToken: 'fake-access',
		});
		upstream.mockResolvedValue(Response.json({ error: 'x' }, { status }));
		await expect(openPage()).rejects.toThrow(page);
		expect(auth.dropSession).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
	});
});
