// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpAccountApi } from './account-api';
import { httpInteractionApi } from './interaction-api';
import { httpLogoutApi } from './logout-api';
import { sameOriginUrl } from './same-origin';

function answer(status: number, body: unknown) {
	const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body, { status })));
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('interaction API client', () => {
	const api = httpInteractionApi('default', 'abc/../x');

	it('SEC-SESS-03: posts JSON to our own origin and escapes path parts', async () => {
		const fetchMock = answer(200, { redirectTo: '/next' });
		const input = { email: 'alice@example.test', password: 'example-password' };
		await expect(api.signIn(input)).resolves.toEqual({
			ok: true,
			value: { redirectTo: '/next' },
		});
		const [url, init] = fetchMock.mock.calls[0] ?? [];
		expect(url).toBe('/realms/default/interaction/abc%2F..%2Fx/api/password');
		expect(init).toMatchObject({
			method: 'POST',
			credentials: 'same-origin',
			redirect: 'error',
			headers: { 'Content-Type': 'application/json' },
		});
	});

	it('returns the error code of the idp', async () => {
		answer(401, { error: 'invalid_credentials' });
		await expect(api.confirmCode('000000')).resolves.toEqual({
			ok: false,
			error: 'invalid_credentials',
		});
	});

	it('passes on why a password is weak', async () => {
		answer(400, { error: 'weak_password', reason: 'blocklisted' });
		await expect(
			api.register({ email: 'alice@example.test', password: 'example-password' }),
		).resolves.toEqual({ ok: false, error: 'weak_password', reason: 'blocklisted' });
	});

	it('SEC-AUTH-04: does the work that the idp asks for and sends the same again, once', async () => {
		// SHA-256 of 'example-salt-of-22-chars.7'.
		const text = new TextEncoder().encode('example-salt-of-22-chars.7');
		const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', text));
		const work = {
			salt: 'example-salt-of-22-chars',
			challenge: Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join(''),
			maxNumber: 100,
			expires: 1_800_000_000,
			signature: 'example-signature-of-the-idp',
		};
		const asked = { error: 'challenge_required', challenge: work };
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(Response.json(asked, { status: 403 }))
			.mockResolvedValueOnce(Response.json({ redirectTo: '/next' }))
			.mockImplementation(() => Promise.resolve(Response.json(asked, { status: 403 })));
		vi.stubGlobal('fetch', fetchMock);
		const input = { email: 'a@example.test', password: 'example-password' };
		await expect(api.signIn(input)).resolves.toMatchObject({ ok: true });
		const sent = fetchMock.mock.calls[1]?.[1]?.body;
		expect(JSON.parse(typeof sent === 'string' ? sent : '')).toEqual({
			...input,
			proof: { salt: work.salt, number: 7, expires: work.expires, signature: work.signature },
		});
		await expect(api.signIn(input)).resolves.toEqual({
			ok: false,
			error: 'challenge_required',
		});
		expect(fetchMock).toHaveBeenCalledTimes(4);
	});

	it('turns a broken, unknown or missing answer into "unavailable"', async () => {
		const unavailable = { ok: false, error: 'unavailable' };
		answer(200, { redirectTo: 5 });
		await expect(api.confirmCode('123456')).resolves.toEqual(unavailable);
		answer(500, { error: 'stack trace' });
		await expect(api.startAuthenticator()).resolves.toEqual(unavailable);
		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
		await expect(api.startAuthenticator()).resolves.toEqual(unavailable);
	});
});

describe('account API client', () => {
	it('SEC-AUTH-06: sends the one-time token in the body, never in the address', async () => {
		const fetchMock = answer(200, { result: 'password_changed' });
		const token = 'example-one-time-token';
		await httpAccountApi('default').completePasswordReset(token, 'example-password');
		const [url, init] = fetchMock.mock.calls[0] ?? [];
		expect(url).toBe('/realms/default/account/api/password-reset/complete');
		expect(init?.body).toContain(token);
	});
});

describe('sign-out API client', () => {
	const xsrf = 'example-sign-out-secret';
	const api = httpLogoutApi('default');

	it('SEC-SESS-03: sends the secret in a form body to our own origin, never in the address', async () => {
		const redirectTo = 'https://app.example.test/bye';
		const fetchMock = answer(200, { redirectTo });
		await expect(api.finish(xsrf, true)).resolves.toEqual({ ok: true, value: { redirectTo } });
		const [url, init] = fetchMock.mock.calls[0] ?? [];
		expect(url).toBe('/realms/default/protocol/openid-connect/logout/confirm');
		expect(init).toMatchObject({
			method: 'POST',
			credentials: 'same-origin',
			redirect: 'error',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: `xsrf=${xsrf}&logout=yes`,
		});
	});

	it('leaves "logout" out for someone who stays signed in', async () => {
		const fetchMock = answer(200, { redirectTo: 'https://app.example.test/' });
		await api.finish(xsrf, false);
		expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(`xsrf=${xsrf}`);
	});

	it('SEC-WEB-06: never follows an answer that is not a web address', async () => {
		answer(200, { redirectTo: ['javascript', 'alert(1)'].join(':') });
		await expect(api.finish(xsrf, true)).resolves.toEqual({ ok: false, error: 'unavailable' });
	});

	it('tells an expired sign-out from a server that does not answer', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>', { status: 400 })));
		await expect(api.finish(xsrf, true)).resolves.toEqual({
			ok: false,
			error: 'interaction_expired',
		});
		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
		await expect(api.finish(xsrf, true)).resolves.toEqual({ ok: false, error: 'unavailable' });
	});
});

describe('sameOriginUrl', () => {
	const origin = 'https://auth.example.com';

	it('keeps the path, query and fragment of our own origin', () => {
		expect(sameOriginUrl('/realms/r/auth/1?a=b#c', origin)).toBe(
			`${origin}/realms/r/auth/1?a=b#c`,
		);
		expect(sameOriginUrl(`${origin}/x`, origin)).toBe(`${origin}/x`);
	});

	it.each([`${origin}//evil.example/x`, '/.//evil.example/x'])(
		'SEC-WEB-06: %s stays on our origin when the browser reads the answer',
		(target) => {
			const url = new URL(sameOriginUrl(target, origin) ?? '', origin);
			expect(url.origin).toBe(origin);
		},
	);

	it.each([
		'https://evil.example/x',
		'//evil.example/x',
		'/\\evil.example',
		['javascript', 'alert(1)'].join(':'),
		'data:text/html,x',
		'http://auth.example.com/x',
		'https://auth.example.com.evil.example/',
		'https://[',
	])('SEC-WEB-06: refuses %s', (target) => {
		expect(sameOriginUrl(target, origin)).toBeUndefined();
	});
});
