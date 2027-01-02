// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	auditQuery,
	clientCreateRequest,
	clientUpdateRequest,
	realmCreateRequest,
	pageUri,
	rolesUpdateRequest,
	userIdParam,
	userSearchQuery,
	userUpdateRequest,
} from './admin.js';
import { passwordLoginRequest } from './interaction.js';

const base = {
	clientId: 'shop',
	name: 'Shop',
	verifyEmailUri: 'https://shop.example.test/verify',
	resetPasswordUri: 'https://shop.example.test/reset',
};

describe('realmCreateRequest', () => {
	it('SEC-SESS-05: takes session limits from 5 minutes to 14 days, the idle one not longer', () => {
		const withLimits = (idleMinutes: number, absoluteMinutes: number) =>
			realmCreateRequest.safeParse({
				slug: 'acme',
				displayName: 'Acme',
				registrationEnabled: true,
				session: { idleMinutes, absoluteMinutes },
			}).success;
		expect(withLimits(5, 5)).toBe(true);
		expect(withLimits(60, 20_160)).toBe(true);
		for (const [idle, absolute] of [
			[4, 60],
			[60, 59],
			[60, 20_161],
			[60.5, 100],
		] as const)
			expect(withLimits(idle, absolute)).toBe(false);
	});

	const acme = { slug: 'acme', displayName: 'Acme', registrationEnabled: false };

	it('trims the name and writes e-mails in English by default', () => {
		expect(realmCreateRequest.parse({ ...acme, displayName: ' Acme ' })).toEqual({
			...acme,
			locale: 'en',
		});
	});

	it('needs a decision about registration, which cannot be changed later', () => {
		const { registrationEnabled, ...undecided } = acme;
		expect(registrationEnabled).toBe(false);
		expect(realmCreateRequest.safeParse(undecided).error?.issues).toMatchObject([
			{ path: ['registrationEnabled'] },
		]);
	});

	it.each(['Ромашка', 'हिन्दी', '株式会社', '42', '❤️'])('takes the name %s', (displayName) => {
		expect(realmCreateRequest.safeParse({ ...acme, displayName }).success).toBe(true);
	});

	// Written as escapes: they look like nothing, which is the point.
	it.each(['\u200b\u2060', '\u3164', '\uffa0', '\u2800', '\u034f', '\ufe0f', '\u0301'])(
		'refuses the invisible name %j',
		(displayName) => {
			expect(realmCreateRequest.safeParse({ ...acme, displayName }).success).toBe(false);
		},
	);

	it.each(['system', 'master', 'vrata', 'admin'])('refuses the reserved slug %s', (slug) => {
		expect(realmCreateRequest.safeParse({ ...acme, slug }).success).toBe(false);
	});

	it.each(['a', '-acme', 'acme-', 'Acme', 'ac me', 'ac/me', 'ac.me', '', 'a'.repeat(33)])(
		'refuses the malformed slug "%s"',
		(slug) => {
			expect(realmCreateRequest.safeParse({ ...acme, slug }).success).toBe(false);
		},
	);

	it.each([
		['an id', { id: '0190a1b2-0000-7000-8000-000000000001' }],
		['raw settings', { settings: { mfa: { required: false } } }],
		['an empty name', { displayName: '  ' }],
		['a name with a link', { displayName: 'Unpaid invoice https://evil.example' }],
		['a name with a domain', { displayName: 'Pay at evil.example' }],
		['a name with an address', { displayName: 'me@example' }],
		['a name with a domain in wide letters', { displayName: 'evil．example' }],
		['a name with a numeric address', { displayName: 'http 203.0.113.7' }],
		['our own name', { displayName: 'VRATA' }],
		['our own name and what it could be', { displayName: 'Vrata Console Support' }],
		['our own name with a Cyrillic letter', { displayName: 'Vr\u0430ta' }],
		['a slug like ours', { slug: 'vrata-console' }],
		['our own name with spaces', { displayName: 'V r a t a — Support' }],
		['our own name in wide letters', { displayName: 'Ｖｒａｔａ' }],
		['an unknown language', { locale: 'xx' }],
	])('refuses %s', (_name, extra) => {
		expect(realmCreateRequest.safeParse({ ...acme, ...extra }).success).toBe(false);
	});
});

describe('admin contracts', () => {
	it.each([
		'http://shop.example.test/cb',
		'http://127.0.0.1:8080/cb',
		'https://shop.example.test/cb#x',
		'https://shop.example.test/cb#',
		'https://*.example.test/cb',
		'https://user:pass@shop.example.test/cb',
		'https://@shop.example.test/cb',
		'HTTPS://shop.example.test/cb',
		'com.example.app:/cb',
		['java', 'script:alert(1)'].join(''),
		'/relative',
		' https://shop.example.test/cb',
		'https://shop.example.test/c\nb',
		'https://shop.example.test/a b',
		'https://shop.example.test\\cb',
		'https://sh\u00f6p.example.test/cb',
		'https:shop.example.test/cb',
		'https:/shop.example.test/cb',
		'https:///shop.example.test/cb',
		`https://shop.example.test/${'a'.repeat(2048)}`,
	])('SEC-API-06: refuses the page %s', (uri) => {
		expect(pageUri.safeParse(uri).success).toBe(false);
		for (const page of [{ verifyEmailUri: uri }, { resetPasswordUri: uri }]) {
			expect(clientCreateRequest.safeParse({ ...base, ...page }).success).toBe(false);
			const { clientId, ...saved } = base;
			expect(clientId).toBe('shop');
			expect(clientUpdateRequest.safeParse({ ...saved, ...page }).success).toBe(false);
		}
	});

	it('accepts exact https pages with path and query', () => {
		expect(pageUri.parse('https://shop.example.test/verify?x=1')).toBe(
			'https://shop.example.test/verify?x=1',
		);
	});

	it('takes an application with both of its pages', () => {
		expect(clientCreateRequest.parse(base)).toEqual(base);
	});

	it.each([
		['no page for the confirmation', { verifyEmailUri: undefined }],
		['no page for a new password', { resetPasswordUri: null }],
		['a redirect address', { redirectUris: ['https://shop.example.test/cb'] }],
		['a client without a secret', { type: 'public' }],
		['a client that skips consent', { firstParty: true }],
		['a grant', { grantTypes: ['client_credentials'] }],
		['raw metadata', { token_endpoint_auth_method: 'none' }],
		['a chosen secret', { clientSecret: 'x' }],
		['a bad client ID', { clientId: 'a b' }],
	])('SEC-API-02: refuses %s', (_name, change) => {
		expect(clientCreateRequest.safeParse({ ...base, ...change }).success).toBe(false);
	});

	it('parses query strings with bounded limits and cursors', () => {
		expect(userSearchQuery.parse({ limit: '10', email: ' Ann ' })).toEqual({
			limit: 10,
			email: 'Ann',
		});
		expect(userSearchQuery.parse({})).toEqual({ limit: 50 });
		expect(userSearchQuery.safeParse({ limit: '101' }).success).toBe(false);
		expect(userSearchQuery.safeParse({ after: 'x' }).success).toBe(false);
		expect(auditQuery.safeParse({ before: '0' }).success).toBe(false);
		expect(auditQuery.safeParse({ before: '99999999999999999999' }).success).toBe(false);
		expect(auditQuery.parse({ before: '42' })).toEqual({ limit: 50, before: '42' });
	});
});

describe('IDs', () => {
	it('SEC-ORG-04: are compared in one spelling, as PostgreSQL does', () => {
		const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
		expect(userIdParam.parse(id.toUpperCase())).toBe(id);
		expect(rolesUpdateRequest.parse({ roles: [id.toUpperCase()] })).toEqual({ roles: [id] });
		expect(userIdParam.safeParse('x').success).toBe(false);
	});
});

describe('auditQuery', () => {
	it('finds an ID in capital letters, which the log never has, and leaves other IDs alone', () => {
		const id = '0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B';
		expect(auditQuery.parse({ actorId: id, targetId: 'My-Shop' })).toMatchObject({
			actorId: id.toLowerCase(),
			targetId: 'My-Shop',
		});
	});
});

describe('userUpdateRequest', () => {
	it('takes an address only with the word whether it counts, or neither', () => {
		const takes = (rest: object) =>
			userUpdateRequest.safeParse({ displayName: 'Ada', ...rest }).success;
		expect(takes({})).toBe(true);
		expect(takes({ email: 'ada@example.test', emailVerified: false })).toBe(true);
		// Vouching for an address that the administrator may not have seen.
		expect(takes({ emailVerified: true })).toBe(false);
		expect(takes({ email: 'ada@example.test' })).toBe(false);
	});
});

describe('input that PostgreSQL would refuse with an error', () => {
	const nul = String.fromCharCode(0);

	it('an audit cursor beyond a 64-bit id', () => {
		expect(auditQuery.safeParse({ before: '9223372036854775807' }).success).toBe(true);
		for (const before of ['9223372036854775808', '9'.repeat(19), 'abc', '-1', '']) {
			expect(auditQuery.safeParse({ before }).success, before).toBe(false);
		}
	});

	it('an unpaired surrogate', () => {
		const name = `a${String.fromCharCode(0xd800)}`;
		expect(clientCreateRequest.safeParse({ ...base, name }).success).toBe(false);
		expect(clientCreateRequest.safeParse({ ...base, name: 'a\u{1f600}' }).success).toBe(true);
	});

	it('a NUL character in a filter, a cursor or a name', () => {
		expect(auditQuery.safeParse({ action: `a${nul}` }).success).toBe(false);
		expect(userSearchQuery.safeParse({ email: `a${nul}` }).success).toBe(false);
		expect(clientCreateRequest.safeParse({ ...base, name: `a${nul}b` }).success).toBe(false);
		expect(passwordLoginRequest.safeParse({ email: `a${nul}b`, password: 'x' }).success).toBe(
			false,
		);
	});
});
