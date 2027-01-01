// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	auditQuery,
	clientCreateRequest,
	clientEmailLinksRequest,
	clientUpdateRequest,
	realmCreateRequest,
	redirectUri,
	userSearchQuery,
} from './admin.js';
import { passwordLoginRequest } from './interaction.js';

const base = {
	clientId: 'shop',
	name: 'Shop',
	type: 'confidential',
	redirectUris: ['https://shop.example.test/callback'],
	grantTypes: ['authorization_code'],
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
	])('SEC-PROT-03, SEC-API-06: refuses the URI %s', (uri) => {
		expect(redirectUri.safeParse(uri).success).toBe(false);
		for (const links of [
			{ verifyEmailUri: uri, resetPasswordUri: null },
			{ verifyEmailUri: null, resetPasswordUri: uri },
		])
			expect(clientEmailLinksRequest.safeParse(links).success).toBe(false);
	});

	it('SEC-API-06: takes both pages of a site, or says which one is missing', () => {
		const links = {
			verifyEmailUri: 'https://shop.example.test/verify',
			resetPasswordUri: null,
		};
		expect(clientEmailLinksRequest.parse(links)).toEqual(links);
		expect(clientEmailLinksRequest.safeParse({ resetPasswordUri: null }).success).toBe(false);
	});

	it('accepts exact https redirect URIs with path and query', () => {
		expect(redirectUri.parse('https://shop.example.test/cb?x=1')).toBe(
			'https://shop.example.test/cb?x=1',
		);
	});

	it('builds a client create request with defaults', () => {
		expect(clientCreateRequest.parse(base)).toEqual({
			...base,
			postLogoutRedirectUris: [],
			firstParty: false,
		});
	});

	it.each([
		['code without redirect URI', { redirectUris: [] }],
		['refresh without code', { grantTypes: ['refresh_token', 'client_credentials'] }],
		['public client credentials', { type: 'public', grantTypes: ['client_credentials'] }],
		['duplicate URI', { redirectUris: ['https://a.example.test/', 'https://a.example.test/'] }],
		['duplicate grant', { grantTypes: ['authorization_code', 'authorization_code'] }],
		['no grant', { grantTypes: [] }],
		['unknown grant', { grantTypes: ['password'] }],
		['implicit field', { response_types: ['token'] }],
		['raw secret', { clientSecret: 'x' }],
		['bad client id', { clientId: 'a b' }],
	])('refuses %s', (_name, change) => {
		expect(clientCreateRequest.safeParse({ ...base, ...change }).success).toBe(false);
	});

	it('allows a confidential client_credentials client without redirect URIs', () => {
		expect(
			clientCreateRequest.safeParse({
				...base,
				redirectUris: [],
				grantTypes: ['client_credentials'],
			}).success,
		).toBe(true);
		expect(
			clientUpdateRequest.safeParse({
				name: 'x',
				redirectUris: [],
				grantTypes: ['authorization_code'],
			}).success,
		).toBe(false);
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
