// SPDX-License-Identifier: Apache-2.0
import { createLogger } from '@vrata/logger';
import type { Avatars } from '@vrata/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import type { InteractionServices } from '../interaction/services.js';
import { createProviderRegistry } from '../oidc/registry.js';
import { PUBLIC_AUTH_URL, testRealmProvider } from '../oidc/test-support.js';

const NAME = `${'a'.repeat(43)}.webp`;
const asked: string[] = [];
const avatars: Avatars = {
	save: () => Promise.reject(new Error('the idp only reads')),
	remove: () => Promise.reject(new Error('the idp only reads')),
	read: (realmId, name) => {
		asked.push(`${realmId}/${name}`);
		return Promise.resolve(
			realmId === 'acme-id' && name === NAME
				? { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/webp' }
				: undefined,
		);
	},
};
let apps: IdpApps;

beforeAll(async () => {
	apps = await createIdpApps(
		{ trustedProxyCidrs: [] },
		createLogger({ service: 'idp-test', level: 'silent' }),
		{ extensions: [] },
		{
			publicAuthUrl: PUBLIC_AUTH_URL,
			registry: createProviderRegistry({
				load: (slug) =>
					slug === 'system' || slug === 'acme' || slug === 'beta'
						? testRealmProvider(
								slug,
								undefined,
								undefined,
								undefined,
								undefined,
								slug === 'system',
							)
						: Promise.resolve(undefined),
			}),
			// No route that needs them is called here.
			interaction: {} as InteractionServices,
			avatars,
		},
	);
}, 30_000);
afterAll(() => apps.close());

const get = (url: string) => apps.publicApp.getHttpAdapter().getInstance().inject({ url });

describe('GET /realms/{realm}/avatars/{name}', () => {
	it('sends the picture, for the page of any site, and lets browsers keep it', async () => {
		const { statusCode, headers, rawPayload } = await get(`/realms/acme/avatars/${NAME}`);
		expect(statusCode).toBe(200);
		expect(rawPayload).toEqual(Buffer.from([1, 2, 3]));
		expect(headers).toMatchObject({
			'content-type': 'image/webp',
			'cache-control': 'public, max-age=86400, immutable',
			'cross-origin-resource-policy': 'cross-origin',
		});
	});

	it('SEC-FILE-01: a browser that opens it can neither guess another type nor run anything', async () => {
		const { headers } = await get(`/realms/acme/avatars/${NAME}`);
		expect(headers['x-content-type-options']).toBe('nosniff');
		expect(headers['content-security-policy']).toBe("default-src 'none'; sandbox");
	});

	it('SEC-FILE-03: looks in the realm of the path only, and a miss is never kept', async () => {
		asked.length = 0;
		for (const path of [`beta/avatars/${NAME}`, 'acme/avatars/x.svg', `none/avatars/${NAME}`]) {
			const { statusCode, headers, body } = await get(`/realms/${path}`);
			expect([path, statusCode]).toEqual([path, 404]);
			expect(headers['cache-control']).toBe('no-store');
			expect(body).toBe('{"error":"not_found"}');
		}
		expect(asked).toEqual([`beta-id/${NAME}`, 'acme-id/x.svg']);
	});

	it('SEC-FILE-03: shows nobody from the realm of the console', async () => {
		asked.length = 0;
		expect((await get(`/realms/system/avatars/${NAME}`)).statusCode).toBe(404);
		expect(asked).toEqual([]);
	});
});
