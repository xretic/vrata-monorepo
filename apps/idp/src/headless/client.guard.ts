// SPDX-License-Identifier: Apache-2.0
// Who may call the headless API (ADR-0022): the backend of a site, with the secret of its client.
// SEC-API-01: the client is looked up inside the realm of the path, so the secret of one
// organization opens nothing in another, and every failure gets the same answer.

import {
	Catch,
	createParamDecorator,
	ForbiddenException,
	Inject,
	Injectable,
	UnauthorizedException,
	type ArgumentsHost,
	type CanActivate,
	type ExceptionFilter,
	type ExecutionContext,
} from '@nestjs/common';
import type { HeadlessError } from '@vrata/contracts/headless';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { errors } from 'oidc-provider';
import { requireJson } from '../interaction/json-origin.guard.js';
import { INTERACTION_DEPS, type InteractionDeps } from '../interaction/services.js';
import type { ProviderRegistry, RealmProvider } from '../oidc/registry.js';

type OidcClient = NonNullable<Awaited<ReturnType<RealmProvider['provider']['Client']['find']>>>;

/** The authenticated caller. Everything it does happens in `realm`. */
export interface HeadlessSite {
	readonly realm: RealmProvider;
	readonly client: OidcClient;
}

interface Credentials {
	readonly clientId: string;
	readonly secret: string;
}

const BASIC = /^basic +([a-z0-9+/]+={0,2})$/i;

/**
 * RFC 6749 §2.3.1: both parts are form-encoded, and only visible ASCII, as oidc-provider reads them.
 * Its comparison ignores NUL characters at the end, so they must not get that far.
 */
function formDecode(value: string): string | undefined {
	try {
		const decoded = decodeURIComponent(value.replace(/\+/g, '%20'));
		return /^[ -~]+$/.test(decoded) ? decoded : undefined;
	} catch {
		return undefined;
	}
}

function basicCredentials(header: string | undefined): Credentials | undefined {
	const encoded = BASIC.exec(header ?? '')?.[1];
	if (encoded === undefined) return undefined;
	const pair = Buffer.from(encoded, 'base64').toString('utf8');
	const colon = pair.indexOf(':');
	if (colon === -1) return undefined;
	const clientId = formDecode(pair.slice(0, colon));
	const secret = formDecode(pair.slice(colon + 1));
	return clientId === undefined || secret === undefined ? undefined : { clientId, secret };
}

/** A client that oidc-provider refuses to load cannot sign anybody in: the same as none. */
async function findUsable(
	{ provider }: RealmProvider,
	clientId: string,
): Promise<OidcClient | undefined> {
	try {
		return await provider.Client.find(clientId);
	} catch (error) {
		if (error instanceof errors.InvalidClientMetadata) return undefined;
		throw error;
	}
}

async function authenticate(
	registry: ProviderRegistry,
	realmSlug: string,
	credentials: Credentials,
): Promise<HeadlessSite | undefined> {
	const realm = await registry.get(realmSlug);
	// SEC-API-02: administrators sign in on our own page only, whatever the flag of a client says.
	if (realm === undefined || realm.realm === 'system') return undefined;
	const client = await findUsable(realm, credentials.clientId);
	if (client?.clientSecret === undefined) return undefined;
	const known = await client.compareClientSecret(credentials.secret);
	return known && client.metadata()['headless'] === true ? { realm, client } : undefined;
}

class InvalidClientException extends UnauthorizedException {}

/** Answers `invalid_client` instead of the generic code of the global filter. */
@Catch(InvalidClientException)
export class InvalidClientFilter implements ExceptionFilter {
	catch(_exception: InvalidClientException, host: ArgumentsHost): void {
		const body: HeadlessError = { error: 'invalid_client' };
		void host
			.switchToHttp()
			.getResponse<FastifyReply>()
			.status(401)
			.header('www-authenticate', 'Basic realm="vrata"')
			.send(body);
	}
}

const sites = new WeakMap<FastifyRequest, HeadlessSite>();

@Injectable()
export class HeadlessClientGuard implements CanActivate {
	readonly #registry: ProviderRegistry;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#registry = deps.registry;
	}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const request = context.switchToHttp().getRequest<FastifyRequest>();
		// SEC-API-07: only browsers send Origin, and the secret does not belong in one.
		if (request.headers.origin !== undefined) throw new ForbiddenException();
		requireJson(request);
		const credentials = basicCredentials(request.headers.authorization);
		const params = request.params as Readonly<Record<string, unknown>>;
		const site =
			credentials === undefined
				? undefined
				: await authenticate(this.#registry, String(params['realm']), credentials);
		if (site === undefined) throw new InvalidClientException();
		sites.set(request, site);
		return true;
	}
}

/** The caller of a guarded route: the only source of the realm and the client. */
export const Site = createParamDecorator((_data: unknown, context: ExecutionContext) => {
	const site = sites.get(context.switchToHttp().getRequest<FastifyRequest>());
	// Only reachable on a route without the guard: a programming error.
	if (site === undefined) throw new ForbiddenException();
	return site;
});
