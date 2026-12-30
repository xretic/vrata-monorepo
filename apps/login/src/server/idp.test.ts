// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as requestReset } from '../app/realms/[realm]/account/api/password-reset/request/route';
import { POST as completeReset } from '../app/realms/[realm]/account/api/password-reset/complete/route';
import { readInteraction, readLook } from './idp';

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock('next/headers', () => ({
	cookies: () =>
		Promise.resolve({
			get: (name: string) => {
				const value = jar.get(name);
				return value === undefined ? undefined : { name, value };
			},
		}),
}));
vi.mock('./config', () => ({
	getConfig: () => ({
		publicAuthUrl: 'https://auth.example.com',
		idpInternalUrl: 'http://idp.internal:3010',
	}),
}));

const upstream = vi.fn<typeof fetch>();
const answer = (status: number, body: unknown) => {
	upstream.mockResolvedValue(Response.json(body, { status }));
};

beforeEach(() => {
	jar.clear();
	upstream.mockReset();
	vi.stubGlobal('fetch', upstream);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const details = {
	uid: 'abc',
	prompt: { name: 'login', reasons: ['login_prompt'], missingScopes: [], missingClaims: [] },
	client: { clientId: 'shop' },
	params: {},
};

describe('readInteraction', () => {
	it('sends only the cookies of this interaction to the idp', async () => {
		jar.set('vrata-default-interaction', 'abc');
		jar.set('vrata-default-interaction.sig', 'sig_-1');
		jar.set('__Host-vrata-default-session', 'session');
		jar.set('vrata-system-interaction', 'other');
		answer(200, details);
		await expect(readInteraction('default', 'abc')).resolves.toEqual({
			state: 'open',
			details,
		});
		const [url, init] = upstream.mock.calls[0] ?? [];
		expect(url).toBe('http://idp.internal:3010/realms/default/interaction/abc');
		expect(new Headers(init?.headers).get('cookie')).toBe(
			'vrata-default-interaction=abc; vrata-default-interaction.sig=sig_-1',
		);
	});

	it('does not let a cookie value add headers or cookies', async () => {
		jar.set('vrata-default-interaction', 'abc; __Host-vrata-default-session=x');
		answer(400, { error: 'interaction_expired' });
		await expect(readInteraction('default', 'abc')).resolves.toEqual({ state: 'expired' });
		const [, init] = upstream.mock.calls[0] ?? [];
		expect(new Headers(init?.headers).get('cookie')).toBe('');
	});

	it('tells an unknown realm from a broken answer', async () => {
		answer(404, { error: 'not_found' });
		await expect(readInteraction('nope', 'abc')).resolves.toEqual({ state: 'unknown-realm' });
		answer(200, { ...details, accountId: 'leak' });
		await expect(readInteraction('default', 'abc')).rejects.toThrow();
	});
});

describe('readLook', () => {
	it('gives what the contract allows', async () => {
		answer(200, { displayName: 'Shop', primaryColor: '#1f4b8f' });
		await expect(readLook('default')).resolves.toEqual({
			displayName: 'Shop',
			primaryColor: '#1f4b8f',
		});
		expect(upstream.mock.lastCall?.[0]).toBe(
			'http://idp.internal:3010/realms/default/branding',
		);
	});

	it('SEC-WEB-04: shows the page without a look rather than with a wrong one', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		answer(200, { displayName: 'Shop', logo: 'https://evil.example/logo.png' });
		await expect(readLook('default')).resolves.toBeUndefined();
		answer(404, { error: 'not_found' });
		await expect(readLook('nope')).resolves.toBeUndefined();
		upstream.mockRejectedValue(new TypeError('fetch failed'));
		await expect(readLook('default')).resolves.toBeUndefined();
	});
});

describe('account route handlers', () => {
	const params = { params: Promise.resolve({ realm: 'default' }) };
	const post = (body: unknown, headers: Record<string, string> = {}) =>
		new Request('https://auth.example.com/realms/default/account/api/x', {
			method: 'POST',
			headers: {
				Origin: 'https://auth.example.com',
				'Content-Type': 'application/json',
				...headers,
			},
			body: JSON.stringify(body),
		});

	it('passes a valid request on and answers with the contract', async () => {
		answer(200, { result: 'check_inbox' });
		const response = await requestReset(post({ email: 'a@example.test' }), params);
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		await expect(response.json()).resolves.toEqual({ result: 'check_inbox' });
		expect(upstream.mock.calls[0]?.[0]).toBe(
			'http://idp.internal:3010/realms/default/account/password-reset/request',
		);
	});

	it('SEC-NET-04: names the browser by the address the proxy saw, not by its own claims', async () => {
		answer(200, { result: 'check_inbox' });
		const sent = async (headers: Record<string, string>) => {
			await requestReset(post({ email: 'a@example.test' }, headers), params);
			return new Headers(upstream.mock.lastCall?.[1]?.headers);
		};
		const headers = await sent({
			'X-Forwarded-For': '10.0.0.1, 203.0.113.7',
			'X-Vrata-Client-Ip': '10.0.0.2',
			'User-Agent': 'Browser/1',
		});
		expect(headers.get('x-vrata-client-ip')).toBe('203.0.113.7');
		expect(headers.get('user-agent')).toBe('Browser/1');
		expect((await sent({ 'X-Forwarded-For': 'nonsense' })).has('x-vrata-client-ip')).toBe(
			false,
		);
		const none = await sent({ 'X-Vrata-Client-Ip': '10.0.0.2' });
		expect(none.has('x-vrata-client-ip')).toBe(false);
	});

	it('SEC-SESS-03: a request from another site never reaches the idp', async () => {
		const response = await requestReset(
			post({ email: 'a@example.test' }, { Origin: 'https://evil.example' }),
			params,
		);
		expect(response.status).toBe(403);
		expect(upstream).not.toHaveBeenCalled();
	});

	it('refuses unknown fields and malformed realms', async () => {
		expect((await requestReset(post({ email: 'a', realm: 'system' }), params)).status).toBe(
			400,
		);
		const bad = { params: Promise.resolve({ realm: '../system' }) };
		expect((await requestReset(post({ email: 'a' }), bad)).status).toBe(404);
		expect(upstream).not.toHaveBeenCalled();
	});

	it('passes on why a password was refused', async () => {
		answer(400, { error: 'weak_password', reason: 'blocklisted' });
		const response = await completeReset(post({ token: 't', password: 'p' }), params);
		expect(response.status).toBe(400);
		await expect(response.json()).resolves.toEqual({
			error: 'weak_password',
			reason: 'blocklisted',
		});
	});

	it('SEC-DATA-03: an answer outside the contract is neither shown nor logged', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		answer(500, { message: 'stack with token-value' });
		const response = await completeReset(post({ token: 'token-value', password: 'p' }), params);
		expect(response.status).toBe(503);
		await expect(response.json()).resolves.toEqual({ error: 'unavailable' });
		expect(JSON.stringify(log.mock.calls)).not.toContain('token-value');
	});
});
