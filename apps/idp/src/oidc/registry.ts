// SPDX-License-Identifier: Apache-2.0
// One oidc-provider instance per realm, built on first use and cached (B1.7). A realm change
// (signing keys rotated, settings edited) invalidates the entry; every idp instance hears about
// it through an InvalidationSource (Valkey pub/sub in production, invalidations.ts). `maxAgeMs` bounds how
// long a change (an edited setting, a revoked signing key) goes unseen when no message comes.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { realmSettings, type RealmSettings } from '@vrata/contracts/realm-settings';
import Provider, { type Adapter, type KoaContextWithOIDC } from 'oidc-provider';
import { AUTH_SESSION_MODEL } from './adapter.js';
import {
	buildProviderConfiguration,
	realmIssuer,
	type RealmProviderInput,
} from './configuration.js';
import { fetchLogout } from './logout.js';
import type { MfaPolicy } from './mfa.js';

type RequestHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

export interface RealmProvider {
	readonly realm: string;
	/** realms.id: repositories are scoped by it. */
	readonly realmId: string;
	/** realms.settings, parsed (registration, password policy, MFA). */
	readonly settings: RealmSettings;
	/** The realm has sign-in pages; otherwise it has the API for the backends of sites (ADR-0023). */
	readonly signInPages: boolean;
	/** Only invited addresses may register, and nobody is told which those are (ADR-0024). */
	readonly invitedOnly: boolean;
	readonly provider: Provider;
	/** When a second factor is due (B1.16); absent where the realm has none. */
	readonly mfa?: MfaPolicy;
	/** Headless sign-ins of this realm that wait for their second factor (SEC-API-04). */
	readonly authSessions: Pick<Adapter, 'find' | 'upsert' | 'consume'>;
	readonly handle: RequestHandler;
}

/** Matches the realm slug check in the database (realms_slug_format). */
const REALM_SLUG = /^[a-z0-9-]{2,32}$/;

/**
 * Discovery of a realm without sign-in pages must not name an endpoint that answers 404 (mount.ts).
 * oidc-provider always writes this one; the other two go with their features.
 */
async function hideAuthorizationEndpoint(ctx: KoaContextWithOIDC, next: () => Promise<unknown>) {
	await next();
	if (!ctx.path.startsWith('/.well-known/')) return;
	const body: unknown = ctx.body;
	if (typeof body !== 'object' || body === null) return;
	ctx.body = Object.fromEntries(
		Object.entries(body).filter(([name]) => name !== 'authorization_endpoint'),
	);
}

/** SEC-API-07: oidc-provider writes these to every answer of its server endpoints. No browser may read them. */
async function dropCorsHeaders(ctx: KoaContextWithOIDC, next: () => Promise<unknown>) {
	await next();
	for (const name of ctx.res.getHeaderNames())
		if (name.startsWith('access-control-')) ctx.remove(name);
}

/**
 * Builds a provider whose issuer comes from configuration (SEC-PROT-09). `proxy` is on because
 * the mount (mount.ts) rewrites every forwarded header from configuration and the trusted-proxy
 * client address before oidc-provider sees the request; nothing client-supplied reaches it.
 */
export function createRealmProvider(
	input: RealmProviderInput,
	realmId: string,
	settings: RealmSettings = realmSettings.parse({}),
	invitedOnly = false,
): RealmProvider {
	const provider = new Provider(
		realmIssuer(input.publicAuthUrl, input.realm),
		buildProviderConfiguration(input),
	);
	provider.proxy = true;
	// oidc-provider answers a bare server_error and reports the cause (a failed query, a bug) only
	// as this event.
	provider.on('server_error', (_ctx, error) => {
		input.events?.failed(error);
	});
	// oidc-provider keeps grants with offline_access when their user signs out. That is right for an
	// app on a phone, not for administrators: signing out ends the console's access too.
	if (input.realm === 'system') {
		provider.on('authorization.success', (ctx) => {
			const { client, session } = ctx.oidc;
			if (client === undefined || session === undefined) return;
			delete session.authorizationFor(client.clientId).persistsLogout;
		});
	}
	provider.use(dropCorsHeaders);
	provider.use(
		input.signInPages
			? fetchLogout(input.realm, input.publicAuthUrl, input.events)
			: hideAuthorizationEndpoint,
	);
	const callback = provider.callback();
	return {
		realm: input.realm,
		realmId,
		settings,
		signInPages: input.signInPages,
		invitedOnly,
		provider,
		authSessions: input.adapter(AUTH_SESSION_MODEL),
		...(input.mfa === undefined ? {} : { mfa: input.mfa }),
		handle: async (req, res) => {
			await callback(req, res);
		},
	};
}

export interface InvalidationSource {
	/** Calls `listener` with a realm slug, or `undefined` for "every realm". Returns unsubscribe. */
	subscribe(listener: (realm: string | undefined) => void): () => void;
}

export interface ProviderRegistry {
	/** The realm's provider, or `undefined` for an unknown realm (never cached). */
	get(realm: string): Promise<RealmProvider | undefined>;
	/** The next request builds the provider again; the old one is kept in case that fails. */
	invalidate(realm?: string): void;
	/** Stops listening to invalidations. */
	close(): void;
}

export interface ProviderRegistryOptions {
	readonly load: (realm: string) => Promise<RealmProvider | undefined>;
	readonly invalidations?: InvalidationSource;
	/** A cached provider is rebuilt after this long; no limit when absent. */
	readonly maxAgeMs?: number;
	/** An invalidated provider is still used until it is this old; 0 when absent. */
	readonly minAgeMs?: number;
	/** Milliseconds since the epoch; injected in tests. */
	readonly now?: () => number;
}

export function createProviderRegistry(options: ProviderRegistryOptions): ProviderRegistry {
	const cache = new Map<string, Promise<RealmProvider | undefined>>();
	const loadedAt = new WeakMap<Promise<RealmProvider | undefined>, number>();
	/** Also a load under way when the change came: it may have read what was there before. */
	const outdated = new WeakSet<Promise<RealmProvider | undefined>>();
	const now = options.now ?? Date.now;
	const stale = (entry: Promise<RealmProvider | undefined>): boolean => {
		const age = now() - (loadedAt.get(entry) ?? 0);
		if (outdated.has(entry) && age >= (options.minAgeMs ?? 0)) return true;
		return options.maxAgeMs !== undefined && age >= options.maxAgeMs;
	};

	const invalidate = (realm?: string): void => {
		for (const [slug, entry] of cache)
			if (realm === undefined || slug === realm) outdated.add(entry);
	};
	const unsubscribe = options.invalidations?.subscribe(invalidate);

	return {
		async get(realm) {
			if (!REALM_SLUG.test(realm)) return undefined;
			const cached = cache.get(realm);
			if (cached !== undefined && !stale(cached)) return cached;
			// Concurrent requests share one load; failures and unknown realms are not cached. A failed
			// rebuild of a stale entry keeps serving the old provider (a database outage must not take
			// discovery and JWKS down), and the next request tries again.
			// The fallback is part of the cached entry, so every request that shares it is covered.
			const loading = options.load(realm);
			const entry = cached === undefined ? loading : loading.catch(() => cached);
			cache.set(realm, entry);
			loadedAt.set(entry, now());
			loading.then(
				(loaded) => {
					if (loaded === undefined && cache.get(realm) === entry) cache.delete(realm);
				},
				() => {
					if (cache.get(realm) !== entry) return;
					if (cached === undefined) cache.delete(realm);
					else cache.set(realm, cached);
				},
			);
			return entry;
		},
		invalidate,
		close() {
			unsubscribe?.();
		},
	};
}
