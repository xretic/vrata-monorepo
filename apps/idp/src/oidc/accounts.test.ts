// SPDX-License-Identifier: Apache-2.0
import { randomToken } from '@vrata/crypto';
import type { AdapterPayload } from 'oidc-provider';
import { describe, expect, it } from 'vitest';
import { accountFinder, siteClients, type AccountView } from './accounts.js';

const ISSUER = 'https://auth.example.test/realms/acme';
const stored = (document: AdapterPayload | undefined) =>
	siteClients(ISSUER, () => Promise.resolve(document))('shop');

describe('siteClients', () => {
	const secret = randomToken();
	const client = {
		client_id: 'shop',
		client_name: 'Shop',
		client_secret: secret,
		first_party: false,
		link_pages: true,
	};

	it('SEC-API-02: decides about the protocol itself, whatever the stored document says', async () => {
		const expected = {
			client_id: 'shop',
			client_name: 'Shop',
			client_secret: secret,
			link_pages: true,
			token_endpoint_auth_method: 'client_secret_basic',
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			redirect_uris: [ISSUER],
		};
		expect(await stored(client)).toEqual(expected);
		expect(
			await stored({
				...client,
				first_party: true,
				token_endpoint_auth_method: 'none',
				grant_types: ['client_credentials'],
				response_types: ['none'],
				redirect_uris: ['https://evil.example/callback'],
				jwks_uri: 'https://evil.example/keys',
				scope: 'openid admin',
			}),
		).toEqual(expected);
	});

	it('SEC-API-02: a client without a secret is no client', async () => {
		const { client_secret: removed, ...open } = client;
		expect(removed).toBe(secret);
		expect(await stored(open)).toBeUndefined();
		expect(await stored(undefined)).toBeUndefined();
	});
});

describe('accountFinder', () => {
	const account: AccountView = {
		id: 'ada',
		email: 'ada@example.test',
		emailVerified: true,
		displayName: null,
		avatar: 'x.webp',
		sessionsRevokedAt: null,
	};
	const pictures = `${ISSUER}/avatars`;
	const asked: string[] = [];
	const site = {
		pictures,
		findRoles: (sub: string) => {
			asked.push(sub);
			return Promise.resolve(['Editor', 'Writer']);
		},
	};
	const claimsOf = async (view: AccountView, scope: string, of?: typeof site) => {
		const find = accountFinder(() => Promise.resolve(view), of);
		const ctx = { oidc: {} } as unknown as Parameters<typeof find>[0];
		return (await find(ctx, 'ada', undefined))?.claims('id_token', scope, {}, []);
	};

	it('gives the address of the picture, if there is one', async () => {
		const picture = `${pictures}/x.webp`;
		expect(await claimsOf(account, 'openid profile', site)).toMatchObject({ picture });
		expect(
			await claimsOf({ ...account, avatar: null }, 'openid profile', site),
		).not.toHaveProperty('picture');
	});

	it('gives the roles to a site that asks for them, and reads them only then', async () => {
		asked.length = 0;
		expect(await claimsOf(account, 'openid profile', site)).not.toHaveProperty('roles');
		expect(asked).toEqual([]);
		expect(await claimsOf(account, 'openid roles', site)).toMatchObject({
			roles: ['Editor', 'Writer'],
		});
		expect(asked).toEqual(['ada']);
	});

	it('SEC-FILE-03: says nothing about pictures and roles in the realm of the console', async () => {
		const claims = await claimsOf(account, 'openid profile roles');
		expect(claims).not.toHaveProperty('picture');
		expect(claims).not.toHaveProperty('roles');
	});
});
