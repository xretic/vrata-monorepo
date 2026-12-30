// SPDX-License-Identifier: Apache-2.0
// Hands /realms/{realm}/.well-known/* and /realms/{realm}/protocol/openid-connect/* to the
// realm's oidc-provider (B1.7). Runs as an onRequest hook, before Fastify parses bodies, because
// oidc-provider reads form posts itself. Everything else under /realms (interaction API, broker
// callbacks) stays with Nest controllers.

import { runWithLogContext } from '@vrata/logger';
import { nameRoute } from '@vrata/server';
import type { FastifyInstance } from 'fastify';
import { REQUEST_ID, ROUTES } from './configuration.js';
import type { ProviderRegistry } from './registry.js';

const PROVIDER_PATH =
	/^\/realms\/([^/?#]+)(\/(?:\.well-known|protocol\/openid-connect)(?:[/?#].*)?)$/;

const LOGGED_PATHS: ReadonlySet<string> = new Set([
	...Object.values(ROUTES),
	`${ROUTES.end_session}/confirm`,
	`${ROUTES.end_session}/success`,
	'/.well-known/openid-configuration',
	'/.well-known/oauth-authorization-server',
]);

/**
 * What only servers call: the backends of sites and of the console. In a realm without sign-in pages these are
 * the only paths (SEC-API-02): exactly these and nothing that starts with them or is spelled differently.
 */
const API_REALM_PATHS: ReadonlySet<string> = new Set([
	ROUTES.token,
	ROUTES.userinfo,
	ROUTES.jwks,
	ROUTES.revocation,
	ROUTES.introspection,
	'/.well-known/openid-configuration',
	'/.well-known/oauth-authorization-server',
]);

const SERVER_PATHS: ReadonlySet<string> = new Set([
	...API_REALM_PATHS,
	ROUTES.pushed_authorization_request,
]);

/** The template for the request log: only known paths, never an ID or anything a client made up. */
function routeTemplate(rest: string): string | undefined {
	const path = rest.split('?', 1)[0] ?? '';
	if (LOGGED_PATHS.has(path)) return `/realms/:realm${path}`;
	return path.startsWith(`${ROUTES.authorization}/`)
		? `/realms/:realm${ROUTES.authorization}/:uid`
		: undefined;
}

export interface MountOptions {
	readonly registry: ProviderRegistry;
	/** VRATA_PUBLIC_AUTH_URL. */
	readonly publicAuthUrl: string;
}

export function mountRealmProviders(fastify: FastifyInstance, options: MountOptions): void {
	const publicUrl = new URL(options.publicAuthUrl);
	const host = publicUrl.host;
	const proto = publicUrl.protocol.slice(0, -1);

	fastify.addHook('onRequest', async (request, reply) => {
		const url = request.raw.url ?? '';
		const match = PROVIDER_PATH.exec(url);
		const [, realm, rest] = match ?? [];
		if (realm === undefined || rest === undefined) return;
		const realmProvider = await options.registry.get(realm);
		// Unknown realm: fall through to Nest, which answers a bare 404.
		if (realmProvider === undefined) return;
		const path = rest.split('?', 1)[0] ?? '';
		// The same for a page of a realm that has none.
		if (!realmProvider.signInPages && !API_REALM_PATHS.has(path)) return;
		// SEC-API-07: refused here, because oidc-provider answers preflights, and echoes any origin, before it
		// knows the client and asks `clientBasedCORS`.
		if (SERVER_PATHS.has(path)) {
			if (request.method === 'OPTIONS') return;
			if (request.headers.origin !== undefined) {
				await reply.status(403).send({ error: 'forbidden' });
				return;
			}
		}

		const template = routeTemplate(rest);
		if (template !== undefined) nameRoute(request, template);
		void reply.hijack();
		const raw = request.raw;
		// SEC-PROT-09: URLs in discovery and redirects come from configuration, never from the
		// client's Host or X-Forwarded-* headers. The client address is the one Fastify derived
		// from the trusted proxy list (SEC-NET-04).
		raw.headers.host = host;
		raw.headers['x-forwarded-host'] = host;
		raw.headers['x-forwarded-proto'] = proto;
		raw.headers['x-forwarded-for'] = request.ip;
		delete raw.headers.forwarded;
		// Express-style mount: the provider routes on the rest and rebuilds URLs from originalUrl.
		Object.assign(raw, { originalUrl: url, [REQUEST_ID]: request.id });
		raw.url = rest;
		// SEC-WEB-03; the provider may set its own value for specific responses.
		reply.raw.setHeader('cache-control', 'no-store');
		// A verified slug (the realm exists), so it may appear in the log lines of this request.
		await runWithLogContext({ realm }, () => realmProvider.handle(raw, reply.raw));
	});
}
