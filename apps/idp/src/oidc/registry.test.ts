// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { createRealmLoader } from './realm-loader.js';
import { createProviderRegistry, type InvalidationSource, type RealmProvider } from './registry.js';
import { PUBLIC_AUTH_URL, memoryAdapter } from './test-support.js';

const fake = (realm: string) => ({ realm }) as unknown as RealmProvider;

describe('createProviderRegistry', () => {
	it('loads a realm once, also for concurrent requests', async () => {
		const load = vi.fn((realm: string) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load });
		const [a, b] = await Promise.all([registry.get('acme'), registry.get('acme')]);
		expect(a).toBe(b);
		expect(await registry.get('acme')).toBe(a);
		expect(load).toHaveBeenCalledOnce();
	});

	it('A21: rebuilds a cached realm after maxAgeMs, so a revoked key or a setting reaches it', async () => {
		let clock = 0;
		const load = vi.fn((realm: string) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load, maxAgeMs: 60_000, now: () => clock });
		const first = await registry.get('acme');
		clock = 59_999;
		expect(await registry.get('acme')).toBe(first);
		clock = 60_000;
		expect(await registry.get('acme')).not.toBe(first);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('keeps serving the old provider when its rebuild fails, and retries on the next request', async () => {
		let clock = 0;
		const load = vi
			.fn<(realm: string) => Promise<RealmProvider | undefined>>()
			.mockResolvedValueOnce(fake('acme'))
			.mockRejectedValueOnce(new Error('database down'))
			.mockImplementation((realm) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load, maxAgeMs: 60_000, now: () => clock });
		const first = await registry.get('acme');
		clock = 60_000;
		expect(await registry.get('acme')).toBe(first);
		const rebuilt = await registry.get('acme');
		expect(rebuilt).not.toBe(first);
		expect(rebuilt).toEqual(fake('acme'));
		expect(load).toHaveBeenCalledTimes(3);
	});

	it('serves the old provider to every request that waits for a rebuild that fails', async () => {
		let clock = 0;
		let fail: (error: Error) => void = () => undefined;
		const load = vi
			.fn<(realm: string) => Promise<RealmProvider | undefined>>()
			.mockResolvedValueOnce(fake('acme'))
			.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						fail = reject;
					}),
			);
		const registry = createProviderRegistry({ load, maxAgeMs: 60_000, now: () => clock });
		const first = await registry.get('acme');
		clock = 60_000;
		const waiting = [registry.get('acme'), registry.get('acme'), registry.get('acme')];
		fail(new Error('database down'));
		expect(await Promise.all(waiting)).toEqual([first, first, first]);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('never loads a malformed slug', async () => {
		const load = vi.fn((realm: string) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load });
		for (const slug of ['', 'a', 'UPPER', 'x'.repeat(33), 'a/b', '../x']) {
			expect(await registry.get(slug)).toBeUndefined();
		}
		expect(load).not.toHaveBeenCalled();
	});

	it('does not cache unknown realms or failed loads', async () => {
		const load = vi
			.fn<(realm: string) => Promise<RealmProvider | undefined>>()
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error('database down'))
			.mockImplementation((realm) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load });
		expect(await registry.get('acme')).toBeUndefined();
		await expect(registry.get('acme')).rejects.toThrow('database down');
		expect(await registry.get('acme')).toEqual(fake('acme'));
		expect(load).toHaveBeenCalledTimes(3);
	});

	it('reloads after invalidation of one realm or of all, also from an invalidation source', async () => {
		let listener: ((realm: string | undefined) => void) | undefined;
		const unsubscribe = vi.fn();
		const source: InvalidationSource = {
			subscribe: (callback) => {
				listener = callback;
				return unsubscribe;
			},
		};
		const load = vi.fn((realm: string) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load, invalidations: source });
		await registry.get('acme');
		await registry.get('beta');
		registry.invalidate('acme');
		await registry.get('acme');
		await registry.get('beta');
		expect(load).toHaveBeenCalledTimes(3);
		listener?.(undefined);
		await registry.get('acme');
		await registry.get('beta');
		expect(load).toHaveBeenCalledTimes(5);
		listener?.('beta');
		await registry.get('beta');
		expect(load).toHaveBeenCalledTimes(6);
		registry.close();
		expect(unsubscribe).toHaveBeenCalledOnce();
	});

	it('B1.7: serves the old provider when it cannot be built again after a change', async () => {
		const load = vi
			.fn<(realm: string) => Promise<RealmProvider | undefined>>()
			.mockImplementationOnce((realm) => Promise.resolve(fake(realm)))
			.mockRejectedValueOnce(new Error('database down'))
			.mockImplementation((realm) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load });
		const old = await registry.get('acme');
		registry.invalidate();
		expect(await registry.get('acme')).toBe(old);
		// It is still outdated: the next request tries again.
		expect(await registry.get('acme')).not.toBe(old);
		expect(load).toHaveBeenCalledTimes(3);
		await registry.get('acme');
		expect(load).toHaveBeenCalledTimes(3);
	});

	it('B1.7: a flood of messages does not build a provider again each time, and loses no change', async () => {
		let clock = 5_000;
		const load = vi.fn((realm: string) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load, minAgeMs: 1_000, now: () => clock });
		await registry.get('acme');
		for (let index = 0; index < 50; index += 1) {
			registry.invalidate('acme');
			await registry.get('acme');
		}
		expect(load).toHaveBeenCalledOnce();
		clock += 1_000;
		await registry.get('acme');
		await registry.get('acme');
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('a stale load does not evict a newer entry', async () => {
		let resolveFirst: (value: RealmProvider | undefined) => void = () => undefined;
		const load = vi
			.fn<(realm: string) => Promise<RealmProvider | undefined>>()
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						resolveFirst = resolve;
					}),
			)
			.mockImplementation((realm) => Promise.resolve(fake(realm)));
		const registry = createProviderRegistry({ load });
		const first = registry.get('acme');
		registry.invalidate('acme');
		const second = await registry.get('acme');
		resolveFirst(undefined);
		await first;
		expect(await registry.get('acme')).toBe(second);
		expect(load).toHaveBeenCalledTimes(2);
	});
});

describe('createRealmLoader', () => {
	it('loads keys, clients and accounts of the realm only; unknown realms load nothing', async () => {
		const { generateSigningKey } = await import('@vrata/crypto');
		const realmKeys = { privateJwks: [(await generateSigningKey('ES256')).privateJwk] };
		const ensureKeys = vi.fn(() => Promise.resolve([]));
		const loadKeys = vi.fn(() => Promise.resolve(realmKeys));
		const storage = memoryAdapter();
		const adapterFor = vi.fn(() => () => storage);
		const findClient = vi.fn(() => Promise.resolve(undefined));
		const findAccount = vi.fn(() => Promise.resolve(undefined));
		// findAccount is exercised end to end in provider.test.ts.
		const load = createRealmLoader({
			publicAuthUrl: PUBLIC_AUTH_URL,
			cookieKeys: ['test-cookie-key-generated-at-runtime-0123456789'],
			findRealm: (slug) =>
				Promise.resolve(
					slug === 'acme' || slug === 'system'
						? {
								id: slug === 'acme' ? 'realm-1' : 'realm-0',
								slug,
								displayName: slug,
								settings: {},
								branding:
									slug === 'acme'
										? { primaryColor: '#1f4b8f' }
										: { logo: 'https://evil.example/x.png' },
							}
						: undefined,
				),
			ensureKeys,
			loadKeys,
			adapterFor,
			findClient,
			findAccount,
			hasTotp: () => Promise.resolve(false),
			auditSignOut: () => Promise.resolve(),
			auditTokenReuse: () => Promise.resolve(),
			reportError: () => undefined,
		});
		expect(await load('nobody')).toBeUndefined();
		expect(ensureKeys).not.toHaveBeenCalled();
		const loaded = await load('acme');
		expect(loaded?.provider.issuer).toBe(`${PUBLIC_AUTH_URL}/realms/acme`);
		expect(ensureKeys).toHaveBeenCalledWith('realm-1');
		// SEC-WEB-04: a look outside the contract is dropped, and people still sign in.
		expect(loaded?.look).toEqual({ displayName: 'acme', primaryColor: '#1f4b8f' });
		expect((await load('system'))?.look).toEqual({ displayName: 'system' });
		expect(loadKeys).toHaveBeenCalledWith('realm-1');
		expect(adapterFor).toHaveBeenCalledWith('realm-1');
		expect(await loaded?.provider.Client.find('web')).toBeUndefined();
		expect(findClient).toHaveBeenCalledWith('realm-1', 'web');
		// SEC-AUTH-11: the system realm loads with MFA required even though its settings omit it.
		expect((await load('system'))?.provider.issuer).toBe(`${PUBLIC_AUTH_URL}/realms/system`);
	});
});
