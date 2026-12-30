// SPDX-License-Identifier: Apache-2.0
// oidc-provider configuration for one realm (B1.7). Every option here was checked against the
// installed oidc-provider 9.16.1 (lib/helpers/defaults.js) and @types/oidc-provider 9.16.1.
// Options pinned by apps/idp/AGENTS.md (response types, PKCE, dev interactions, registration,
// algorithms, issuer, cookie names) change only with an ADR.

import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { errors } from 'oidc-provider';
import { ACR, interactionPolicyWith, type MfaPolicy } from './mfa.js';
import type {
	AdapterFactory,
	ClientAuthMethod,
	Configuration,
	ErrorOut,
	FindAccount,
	Grant,
	JWK,
	KoaContextWithOIDC,
	SigningAlgorithm,
} from 'oidc-provider';

/** SEC-PROT-08: the only JWS algorithms Vrata accepts or produces. */
export const SIGNING_ALG_ALLOW_LIST: readonly SigningAlgorithm[] = Object.freeze([
	'RS256',
	'PS256',
	'ES256',
	'EdDSA',
]);

/**
 * Client authentication without shared-secret JWTs: `client_secret_jwt` would need HS256,
 * which SEC-PROT-08 excludes. `none` is for public clients, which must use PKCE (SEC-PROT-02).
 */
const CLIENT_AUTH_METHODS: readonly ClientAuthMethod[] = Object.freeze([
	'client_secret_basic',
	'client_secret_post',
	'private_key_jwt',
	'none',
]);

/** Keycloak-compatible paths under the issuer (docs/architecture/routing-and-origins.md). */
export const ROUTES = Object.freeze({
	authorization: '/protocol/openid-connect/auth',
	token: '/protocol/openid-connect/token',
	userinfo: '/protocol/openid-connect/userinfo',
	jwks: '/protocol/openid-connect/certs',
	end_session: '/protocol/openid-connect/logout',
	revocation: '/protocol/openid-connect/revoke',
	introspection: '/protocol/openid-connect/token/introspect',
	pushed_authorization_request: '/protocol/openid-connect/ext/par/request',
});

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Seconds. Signed tokens live ≤ 24 h so a retired key's 2-day grace covers them (B1.8). */
export const DEFAULT_TTL = Object.freeze({
	/** SEC-PROT-06: ≤ 10 minutes. */
	AccessToken: 5 * MINUTE,
	/** SEC-PROT-04: ≤ 60 seconds. */
	AuthorizationCode: 60,
	ClientCredentials: 5 * MINUTE,
	IdToken: 60 * MINUTE,
	Interaction: 10 * MINUTE,
	/** SEC-SESS-05 default absolute timeout for end users. */
	Session: 14 * DAY,
	Grant: 14 * DAY,
	RefreshToken: 14 * DAY,
});

/**
 * SEC-SESS-05: how long a sign-in lasts. oidc-provider saves the session again on every request
 * that uses it, with `ttl.Session`, so that TTL is an idle timeout; the absolute limit counts
 * from the sign-in (`loginTs`).
 */
export interface SessionLimits {
	readonly idleSeconds: number;
	readonly absoluteSeconds: number;
}

/** End users: 14 days from sign-in, however active (the requirement's default). */
export const END_USER_SESSION: SessionLimits = Object.freeze({
	idleSeconds: 14 * DAY,
	absoluteSeconds: 14 * DAY,
});

/**
 * Administrators (`system` realm): 30 minutes idle, 12 hours at most. Refresh tokens follow the
 * same limits, so the console cannot keep an abandoned admin session alive by refreshing.
 */
export const ADMIN_SESSION: SessionLimits = Object.freeze({
	idleSeconds: 30 * MINUTE,
	absoluteSeconds: 12 * HOUR,
});

/**
 * Seconds left under both limits; at least 1, which oidc-provider requires of a TTL. Whoever uses
 * it must also refuse what is past the absolute limit, or renewing every second defeats it.
 */
export function remainingSeconds(limits: SessionLimits, ageSeconds: number): number {
	const age = Number.isFinite(ageSeconds) && ageSeconds > 0 ? ageSeconds : 0;
	return Math.max(1, Math.floor(Math.min(limits.idleSeconds, limits.absoluteSeconds - age)));
}

/**
 * The limits an organization has set. For administrators they can only be stricter than ADMIN_SESSION.
 * `undefined` when it has set none.
 */
export function realmSession(
	realm: string,
	session: RealmSettings['session'],
): SessionLimits | undefined {
	if (session === undefined) return undefined;
	const idleSeconds = session.idleMinutes * MINUTE;
	const absoluteSeconds = session.absoluteMinutes * MINUTE;
	if (realm !== 'system') return { idleSeconds, absoluteSeconds };
	return {
		idleSeconds: Math.min(idleSeconds, ADMIN_SESSION.idleSeconds),
		absoluteSeconds: Math.min(absoluteSeconds, ADMIN_SESSION.absoluteSeconds),
	};
}

const epochSeconds = () => Math.floor(Date.now() / 1000);

/** Cookie names (routing-and-origins.md#cookies). The session cookie is pinned to the host. */
export function cookieNames(realm: string): {
	session: string;
	interaction: string;
	resume: string;
} {
	return {
		session: `__Host-vrata-${realm}-session`,
		// Path-scoped by the library, so `__Host-` is impossible: plain names, Secure + HttpOnly.
		interaction: `vrata-${realm}-interaction`,
		resume: `vrata-${realm}-resume`,
	};
}

const HTML_ESCAPES: Readonly<Record<string, string>> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
};

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Only the error code is shown: descriptions can echo request input. */
const ERROR_CODE = /^[a-z_]{1,64}$/;

/** A page without styles, scripts or external resources: the CSP allows none of them. */
function page(title: string, body: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body>
<h1>${title}</h1>
${body}
</body>
</html>`;
}

/** Where mount.ts puts our own ID of the request, the one in the log and in the audit trail. */
export const REQUEST_ID = Symbol('vrata.request-id');

/** Lets support find the request in the log (F1.8). Never an ID that the client sent. */
function reference(request: object): string {
	const id: unknown = Reflect.get(request, REQUEST_ID);
	return typeof id === 'string' ? `\n<p>Request: <code>${escapeHtml(id)}</code></p>` : '';
}

/**
 * Error page for browser-facing endpoints: no external resources, no scripts, no description
 * (it may echo request parameters), the error code only when it is a plain OAuth code.
 */
export function renderError(ctx: KoaContextWithOIDC, out: ErrorOut): void {
	const code =
		typeof out.error === 'string' && ERROR_CODE.test(out.error) ? out.error : 'server_error';
	ctx.type = 'html';
	ctx.body = page(
		'Sign-in error',
		`<p>The request could not be completed. Return to the application and try again.</p>
<p>Error code: <code>${escapeHtml(code)}</code></p>${reference(ctx.req)}`,
	);
}

/**
 * No page: logout.ts sends the browser to the login app's instead. Without this oidc-provider
 * renders its own, which loads a font from Google.
 */
function logoutSource(): void {
	return undefined;
}

/**
 * Where a sign-out without `post_logout_redirect_uri` ends, whether the user confirmed it or not,
 * so it must not claim which one it was.
 */
function postLogoutSuccessSource(ctx: KoaContextWithOIDC): void {
	ctx.type = 'html';
	ctx.body = page('Done', '<p>Your choice was saved. You can close this page.</p>');
}

/**
 * CORS for browser-based clients (token, userinfo, revocation…): only the exact origins of the
 * client's registered redirect URIs. No wildcard, no prefix match (SEC-PROT-03).
 */
export function clientBasedCORS(
	_ctx: KoaContextWithOIDC,
	origin: string,
	client: { readonly redirectUris?: readonly string[] | undefined },
): boolean {
	for (const uri of client.redirectUris ?? []) {
		let url: URL;
		try {
			url = new URL(uri);
		} catch {
			// A redirect URI that is not a URL can never match an origin.
			continue;
		}
		// Custom-scheme URIs (native apps) have the opaque origin "null", which sandboxed frames and
		// file: pages also send: only web origins can be allowed.
		if ((url.protocol === 'https:' || url.protocol === 'http:') && url.origin === origin)
			return true;
	}
	return false;
}

/** Standard claims by scope (OIDC Core §5.4); the provider releases only granted ones. */
const CLAIMS = Object.freeze({
	acr: null,
	amr: null,
	auth_time: null,
	iss: null,
	sid: null,
	// B1.16: every ID token says how the user signed in (docs/architecture/mfa.md); oidc-provider
	// releases `acr` and `amr` only for claims in a granted scope or the `claims` parameter.
	openid: ['sub', 'acr', 'amr'],
	profile: ['name'],
	email: ['email', 'email_verified'],
});

/**
 * Flags of `oidc_clients`. First-party clients get an implicit grant: no consent screen. Headless
 * ones may call the sign-in API (ADR-0022).
 */
const CLIENT_FLAGS = ['first_party', 'headless'];

export function validateExtraClientMetadata(_ctx: unknown, key: string, value: unknown): void {
	if (CLIENT_FLAGS.includes(key) && value !== undefined && typeof value !== 'boolean') {
		throw new errors.InvalidClientMetadata(`${key} must be a boolean`);
	}
}

/** The items of `requested` that the space-separated `granted` does not contain. */
function missingFrom(granted: string, requested: Iterable<string>): string[] {
	const have = new Set(granted.split(' '));
	return [...requested].filter((item) => !have.has(item));
}

/**
 * Loads the session's grant for the client. First-party clients never see the consent screen:
 * whatever they request and the grant lacks (all of it when there is no grant yet, or when the
 * old one expired or was revoked) is granted here, and nothing more.
 */
async function loadExistingGrant(ctx: KoaContextWithOIDC): Promise<Grant | undefined> {
	const { oidc } = ctx;
	const client = oidc.client;
	const session = oidc.session;
	if (client === undefined || session === undefined) return undefined;
	const grantId = oidc.result?.consent?.grantId ?? session.grantIdFor(client.clientId);
	const existing =
		typeof grantId === 'string' ? await oidc.provider.Grant.find(grantId) : undefined;
	if (client.metadata()['first_party'] !== true || session.accountId === undefined)
		return existing;
	const grant =
		existing ??
		new oidc.provider.Grant({ clientId: client.clientId, accountId: session.accountId });
	let changed = existing === undefined;
	const scopes = missingFrom(grant.getOIDCScope(), oidc.requestParamOIDCScopes);
	if (scopes.length > 0) {
		grant.addOIDCScope(scopes);
		changed = true;
	}
	const claims = missingFrom(grant.getOIDCClaims().join(' '), oidc.requestParamClaims);
	if (claims.length > 0) {
		grant.addOIDCClaims(claims);
		changed = true;
	}
	const resources = oidc.params?.['resource'];
	const otherScopes = [...oidc.requestParamScopes].filter(
		(scope) => !oidc.requestParamOIDCScopes.has(scope),
	);
	const requested =
		typeof resources === 'string' ? [resources] : Array.isArray(resources) ? resources : [];
	// Each resource was already checked by getResourceServerInfo (unknown → invalid_target).
	for (const resource of requested.filter(
		(value): value is string => typeof value === 'string',
	)) {
		const missing = missingFrom(grant.getResourceScope(resource), otherScopes);
		if (missing.length > 0) {
			grant.addResourceScope(resource, missing.join(' '));
			changed = true;
		}
	}
	if (changed) await grant.save();
	return grant;
}

/** A resource server that receives JWT access tokens (RFC 8707, RFC 9068; SEC-PROT-06). */
interface ResourceServerSpec {
	/** The token's `aud`. */
	readonly audience: string;
	/** Space-separated scopes this server accepts; other requested scopes are dropped. */
	readonly scope: string;
	/**
	 * Only first-party clients (the console) may get tokens for it: a third-party client of the
	 * realm must not obtain an admin token just because an administrator consented.
	 */
	readonly firstPartyOnly?: boolean;
}

/**
 * admin-api (docs/architecture/services.md): resource indicators must be absolute URIs, so the
 * indicator is a URN while the audience stays `vrata-admin-api`.
 */
export const ADMIN_API_RESOURCE = 'urn:vrata:admin-api';

/** admin-api accepts tokens of the `system` realm only. */
function resourceServersFor(realm: string): Readonly<Record<string, ResourceServerSpec>> {
	return realm === 'system'
		? {
				[ADMIN_API_RESOURCE]: {
					audience: 'vrata-admin-api',
					scope: 'admin',
					firstPartyOnly: true,
				},
			}
		: {};
}

/** A refresh token or authorization code presented a second time (SEC-PROT-04/05). */
export interface TokenReuse {
	readonly grantType: 'refresh_token' | 'authorization_code';
	readonly clientId: string | undefined;
	readonly accountId: string | undefined;
}

/** A user signed out here, on their own or because somebody else signs in. */
export interface SignedOut {
	readonly accountId: string;
	/** The application that sent the user to sign out, if it said so. */
	readonly clientId: string | undefined;
	readonly ip: string;
	readonly userAgent: string | undefined;
}

export interface ProviderEvents {
	/** Writes the audit event. The user is signed out already: a failure is only reported. */
	signedOut(event: SignedOut): Promise<void>;
	/** Writes the audit event. Must not throw past this point: revocation happens regardless. */
	tokenReuse(event: TokenReuse): Promise<void>;
	/** Reports an internal error of the provider or of an event handler (logging). */
	failed(error: unknown): void;
}

export interface RealmProviderInput {
	/** Realm slug; it is part of the issuer, the routes and the cookie names. */
	readonly realm: string;
	/** VRATA_PUBLIC_AUTH_URL (origin, no trailing slash). The issuer never comes from headers. */
	readonly publicAuthUrl: string;
	/** Cookie signing keys, newest first. */
	readonly cookieKeys: readonly string[];
	/** Private JWKs, active key of each algorithm first (loadSigningKeys, B1.8). */
	readonly jwks: readonly Readonly<Record<string, string>>[];
	readonly adapter: AdapterFactory;
	readonly findAccount: FindAccount;
	/** Overrides per realm (SEC-SESS-05); defaults to DEFAULT_TTL. */
	readonly ttl?: Partial<Record<keyof typeof DEFAULT_TTL, number>>;
	/**
	 * Idle and absolute limits of a sign-in (SEC-SESS-05), refresh tokens included. By default
	 * ADMIN_SESSION for the `system` realm; elsewhere END_USER_SESSION, for sessions only.
	 */
	readonly session?: SessionLimits;
	/** Resource indicator → server; defaults to resourceServersFor(realm). */
	readonly resourceServers?: Readonly<Record<string, ResourceServerSpec>>;
	readonly events?: ProviderEvents;
	/** Second factor (B1.16). Required for the `system` realm (SEC-AUTH-11). */
	readonly mfa?: MfaPolicy;
}

/** SEC-PROT-09: issuer = `${VRATA_PUBLIC_AUTH_URL}/realms/{realm}`. */
export function realmIssuer(publicAuthUrl: string, realm: string): string {
	return `${publicAuthUrl}/realms/${realm}`;
}

/**
 * Revokes the whole grant whenever oidc-provider calls it from the token endpoint: there it is
 * only called on reuse of a consumed refresh token or authorization code. The reuse is audited
 * first; an audit failure is reported and never stops the revocation.
 */
function revokeGrantPolicy(events: ProviderEvents | undefined) {
	return async (ctx: KoaContextWithOIDC): Promise<boolean> => {
		const { oidc } = ctx;
		if (oidc.route === 'token') {
			const grantType =
				oidc.params?.['grant_type'] === 'refresh_token'
					? 'refresh_token'
					: 'authorization_code';
			const code = oidc.params?.['code'];
			try {
				// On code reuse oidc-provider has not stored the code as an entity yet: read it back
				// (a consumed code is still found) for the account it was issued to.
				const source =
					oidc.entities.RefreshToken ??
					oidc.entities.AuthorizationCode ??
					(grantType === 'authorization_code' && typeof code === 'string'
						? await oidc.provider.AuthorizationCode.find(code, {
								ignoreExpiration: true,
							})
						: undefined);
				await events?.tokenReuse({
					grantType,
					clientId: oidc.client?.clientId,
					accountId: source?.accountId,
				});
			} catch (error) {
				events?.failed(error);
			}
			return true;
		}
		// oidc-provider's default: revoking an access token alone keeps the grant.
		return !(oidc.route === 'revocation' && oidc.entities.AccessToken !== undefined);
	};
}

/**
 * B1.19: JWT access tokens for a resource server carry `acr` and `amr` of the authentication
 * they come from (the code, or the refresh token on refresh), so admin-api can require MFA for
 * writes. Opaque tokens and client credentials get nothing extra.
 */
function extraTokenClaims(
	ctx: KoaContextWithOIDC,
	token: { readonly kind: string; readonly resourceServer?: unknown },
): Record<string, unknown> | undefined {
	if (token.kind !== 'AccessToken' || token.resourceServer === undefined) return undefined;
	const source = ctx.oidc.entities.AuthorizationCode ?? ctx.oidc.entities.RefreshToken;
	if (source === undefined) return undefined;
	return {
		...(source.acr === undefined ? {} : { acr: source.acr }),
		...(source.amr === undefined ? {} : { amr: source.amr }),
	};
}

export function buildProviderConfiguration(input: RealmProviderInput): Configuration {
	const cookieKeys = [...input.cookieKeys];
	if (cookieKeys.length === 0)
		throw new TypeError('buildProviderConfiguration: cookie keys are required');
	if (input.jwks.length === 0)
		throw new TypeError('buildProviderConfiguration: signing keys are required');
	for (const jwk of input.jwks) {
		if (!SIGNING_ALG_ALLOW_LIST.some((alg) => alg === jwk['alg'])) {
			throw new TypeError('buildProviderConfiguration: signing key algorithm is not allowed');
		}
	}
	if (input.realm === 'system' && input.mfa?.required !== true) {
		throw new TypeError('buildProviderConfiguration: the system realm requires MFA');
	}
	const ttl = { ...DEFAULT_TTL, ...input.ttl };
	const admin = input.realm === 'system';
	const session = input.session ?? (admin ? ADMIN_SESSION : END_USER_SESSION);
	const limitsRefresh = admin || input.session !== undefined;
	const resourceServers = input.resourceServers ?? resourceServersFor(input.realm);
	const algorithms = [...SIGNING_ALG_ALLOW_LIST];
	const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const };

	return {
		adapter: input.adapter,
		findAccount: input.findAccount,
		jwks: { keys: input.jwks.map((jwk): JWK => ({ ...jwk })) },
		// Clients come from the database through the adapter (B1.9), never from configuration.
		clients: [],
		// SEC-PROT-01: authorization code flow only; implicit and hybrid do not exist.
		responseTypes: ['code'],
		// SEC-PROT-02: PKCE for every client. oidc-provider 9 only implements S256.
		pkce: { required: () => true },
		// SEC-PROT-03: redirect_uri is always sent and compared exactly.
		allowOmittingSingleRegisteredRedirectUri: false,
		clientAuthMethods: [...CLIENT_AUTH_METHODS],
		scopes: ['openid', 'offline_access', 'profile', 'email'],
		claims: {
			...CLAIMS,
			openid: [...CLAIMS.openid],
			profile: [...CLAIMS.profile],
			email: [...CLAIMS.email],
		},
		extraClientMetadata: {
			properties: [...CLIENT_FLAGS],
			validator: validateExtraClientMetadata,
		},
		loadExistingGrant,
		// SEC-PROT-05: every refresh returns a new refresh token; reuse revokes the grant.
		rotateRefreshToken: true,
		revokeGrantPolicy: revokeGrantPolicy(input.events),
		extraTokenClaims,
		routes: { ...ROUTES },
		ttl: {
			...ttl,
			// An explicit per-realm number wins; otherwise the idle and absolute limits apply.
			Session:
				input.ttl?.Session ??
				((_ctx, current) =>
					remainingSeconds(
						session,
						typeof current.loginTs === 'number' ? epochSeconds() - current.loginTs : 0,
					)),
			// Every refresh restarts the idle period, never the absolute one.
			...(limitsRefresh
				? {
						// Counted from the sign-in (authTime), so a new code exchange restarts nothing.
						RefreshToken: (_ctx, token) => {
							const since =
								typeof token.authTime === 'number' ? token.authTime : token.iiat;
							const age = typeof since === 'number' ? epochSeconds() - since : 0;
							if (age >= session.absoluteSeconds)
								throw new errors.InvalidGrant(
									'the sign-in reached its absolute lifetime',
								);
							return remainingSeconds(session, age);
						},
					}
				: {}),
		},
		cookies: {
			names: cookieNames(input.realm),
			long: { ...cookieOptions },
			short: { ...cookieOptions },
			keys: cookieKeys,
		},
		enabledJWA: {
			clientAuthSigningAlgValues: algorithms,
			idTokenSigningAlgValues: algorithms,
			userinfoSigningAlgValues: algorithms,
			introspectionSigningAlgValues: algorithms,
			authorizationSigningAlgValues: algorithms,
			requestObjectSigningAlgValues: algorithms,
			// Proofs signed by clients; the library default adds the fully-specified `Ed25519`.
			dPoPSigningAlgValues: ['ES256', 'EdDSA'],
			attestSigningAlgValues: ['ES256', 'EdDSA'],
		},
		clientBasedCORS,
		renderError,
		// B1.16: `amr`/`acr` come from the interaction result and reach the ID token unchanged.
		acrValues: [ACR.singleFactor, ACR.mfa],
		interactions: {
			policy: interactionPolicyWith(input.mfa, session.absoluteSeconds),
			url: (_ctx, interaction) => `/realms/${input.realm}/interaction/${interaction.uid}`,
		},
		features: {
			// The login app renders interactions; the built-in pages must never be reachable.
			devInteractions: { enabled: false },
			// SEC-PROT-10: clients are created by admins only.
			registration: { enabled: false },
			registrationManagement: { enabled: false },
			// SEC-PROT-11: both require client authentication (oidc-provider's default policy).
			introspection: {
				enabled: true,
				// A public client only names itself. By default it could introspect its own tokens.
				allowedPolicy: (_ctx, client) => client.clientAuthMethod !== 'none',
			},
			revocation: { enabled: true },
			rpInitiatedLogout: { enabled: true, logoutSource, postLogoutSuccessSource },
			userinfo: { enabled: true },
			// SEC-PROT-06: access tokens for a resource server are JWTs with its `aud`, 5 minutes.
			// Without a resource, the access token is opaque and only good for userinfo.
			resourceIndicators: {
				enabled: true,
				defaultResource: () => undefined,
				useGrantedResource: () => false,
				getResourceServerInfo: (_ctx, resourceIndicator, client) => {
					const server = Object.hasOwn(resourceServers, resourceIndicator)
						? resourceServers[resourceIndicator]
						: undefined;
					if (server === undefined) throw new errors.InvalidTarget();
					if (
						server.firstPartyOnly === true &&
						client.metadata()['first_party'] !== true
					) {
						throw new errors.InvalidTarget();
					}
					return {
						audience: server.audience,
						scope: server.scope,
						accessTokenTTL: ttl.AccessToken,
						accessTokenFormat: 'jwt',
						jwt: { sign: { alg: 'ES256' } },
					};
				},
			},
			encryption: { enabled: false },
			requestObjects: { enabled: false },
			claimsParameter: { enabled: false },
		},
	};
}
