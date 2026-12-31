// SPDX-License-Identifier: Apache-2.0
import { randomToken } from '@vrata/crypto';
import type { AdapterPayload } from 'oidc-provider';
import { describe, expect, it } from 'vitest';
import { siteClients } from './accounts.js';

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
