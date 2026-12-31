// SPDX-License-Identifier: Apache-2.0
// Stand-in for apps/idp until it can run in CI (B0.6): the same `oidc-provider`, the same routes,
// cookies and API contracts, with people and tokens in memory. What it leaves out: rate limits,
// password hashing, audit, and everything else that its own tests cover.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { passwordLoginSubmission, totpRequest } from '@vrata/contracts/interaction';
import { exportJWK, generateKeyPair } from 'jose';
import Provider, { errors, interactionPolicy, type KoaContextWithOIDC } from 'oidc-provider';
import { accountAction, refuse, type Refusal, type Step } from './accounts.ts';
import { checkCode, findPerson, people, startEnrollment, type Person } from './directory.ts';
import { headlessStep } from './headless.ts';
import { readJson, send } from './http.ts';
import { askForWork, solved, UNDER_ATTACK } from './work.ts';
import { fetchLogout } from './logout.ts';
import { ORIGINS, readGenerated, REALMS, type Realm } from './settings.ts';

const generated = readGenerated();
const MFA = 'vrata:loa:2';
const PASSWORD_ONLY = 'vrata:loa:1';
const ADMIN_API = 'urn:vrata:admin-api';

const ISSUER = (realm: Realm) => `${ORIGINS.auth}/realms/${realm}`;

/** What an organization has (apps/idp/src/oidc/mount.ts): no page, so no authorization endpoint either. */
const API_PATHS = new Set([
	'/protocol/openid-connect/token',
	'/protocol/openid-connect/userinfo',
	'/protocol/openid-connect/certs',
	'/protocol/openid-connect/revoke',
	'/.well-known/openid-configuration',
]);

/** One key per algorithm, like a new realm. */
async function signingKeys() {
	const keys = [];
	for (const alg of ['RS256', 'ES256']) {
		const { privateKey } = await generateKeyPair(alg, { extractable: true });
		keys.push({ ...(await exportJWK(privateKey)), alg, use: 'sig', kid: `test-${alg}` });
	}
	return keys;
}

/** The `mfa` step after sign-in (apps/idp/src/oidc/mfa.ts). */
function policy(realm: Realm) {
	const { Check, Prompt, base } = interactionPolicy;
	const due = (ctx: KoaContextWithOIDC) => {
		const { accountId, amr } = ctx.oidc.session ?? {};
		const one = people.find(({ id }) => id === accountId);
		if (one === undefined || amr?.includes('otp') === true) return undefined;
		if (one.totp !== undefined) return 'mfa_required';
		return realm === 'system' ? 'mfa_enrollment_required' : undefined;
	};
	const prompts = base();
	// `prompt=consent` brings the console a refresh token, not a question to the person.
	prompts.get('consent')?.checks.remove('consent_prompt');
	prompts.add(
		new Prompt(
			{ name: 'mfa', requestable: false },
			...(['mfa_required', 'mfa_enrollment_required'] as const).map(
				(reason) =>
					new Check(reason, reason, (ctx) =>
						due(ctx) === reason ? Check.REQUEST_PROMPT : Check.NO_NEED_TO_PROMPT,
					),
			),
		),
		1,
	);
	return prompts;
}

const CLIENTS = {
	default: {
		client_id: 'demo-rp',
		client_name: 'Demo app',
		client_secret: generated.demoClientSecret,
		redirect_uris: [ISSUER('default')],
		grant_types: ['authorization_code', 'refresh_token'],
	},
	system: {
		client_id: 'console',
		client_name: 'Vrata console',
		client_secret: generated.consoleClientSecret,
		redirect_uris: [`${ORIGINS.console}/auth/callback`],
		post_logout_redirect_uris: [`${ORIGINS.console}/`],
		grant_types: ['authorization_code', 'refresh_token'],
	},
};

async function createProvider(realm: Realm): Promise<Provider> {
	const cookie = { httpOnly: true, secure: true, sameSite: 'lax' } as const;
	const provider = new Provider(ISSUER(realm), {
		clients: [CLIENTS[realm]],
		jwks: { keys: await signingKeys() },
		findAccount: (_ctx, id) => {
			const one = people.find((candidate) => candidate.id === id && !candidate.disabled);
			if (one === undefined) return undefined;
			return {
				accountId: id,
				claims: () => ({
					sub: id,
					email: one.email,
					email_verified: one.verified,
					...(one.name === null ? {} : { name: one.name }),
				}),
			};
		},
		// The console is ours: nobody is asked (apps/idp/src/oidc/configuration.ts).
		loadExistingGrant: async ({ oidc }) => {
			const { client, session } = oidc;
			if (client === undefined || session?.accountId === undefined) return undefined;
			const grantId = session.grantIdFor(client.clientId);
			const { accountId } = session;
			const grant =
				(grantId === undefined ? undefined : await oidc.provider.Grant.find(grantId)) ??
				new oidc.provider.Grant({ accountId, clientId: client.clientId });
			grant.addOIDCScope([...oidc.requestParamOIDCScopes].join(' '));
			for (const [resource, server] of Object.entries(oidc.resourceServers ?? {}))
				grant.addResourceScope(resource, server.scope);
			await grant.save();
			return grant;
		},
		responseTypes: ['code'],
		pkce: { required: () => true },
		scopes: ['openid', 'offline_access', 'profile', 'email'],
		claims: {
			openid: ['sub', 'acr', 'amr'],
			profile: ['name'],
			email: ['email', 'email_verified'],
		},
		rotateRefreshToken: true,
		ttl: { AccessToken: 300, AuthorizationCode: 60, IdToken: 3_600, Interaction: 600 },
		extraTokenClaims: (ctx, token) => {
			const source = ctx.oidc.entities.AuthorizationCode ?? ctx.oidc.entities.RefreshToken;
			return token.kind === 'AccessToken' && source?.acr !== undefined
				? { acr: source.acr, amr: source.amr }
				: undefined;
		},
		routes: {
			authorization: '/protocol/openid-connect/auth',
			token: '/protocol/openid-connect/token',
			userinfo: '/protocol/openid-connect/userinfo',
			jwks: '/protocol/openid-connect/certs',
			end_session: '/protocol/openid-connect/logout',
			revocation: '/protocol/openid-connect/revoke',
		},
		cookies: {
			names: {
				session: `__Host-vrata-${realm}-session`,
				interaction: `vrata-${realm}-interaction`,
				resume: `vrata-${realm}-resume`,
			},
			long: cookie,
			short: cookie,
			keys: [generated.cookieKey],
		},
		acrValues: [PASSWORD_ONLY, MFA],
		interactions: {
			policy: policy(realm),
			url: (_ctx, { uid }) => `/realms/${realm}/interaction/${uid}`,
		},
		features: {
			devInteractions: { enabled: false },
			revocation: { enabled: true },
			rpInitiatedLogout: { enabled: true },
			resourceIndicators: {
				enabled: true,
				defaultResource: () => undefined,
				useGrantedResource: () => false,
				getResourceServerInfo: (_ctx, resource) => {
					if (realm !== 'system' || resource !== ADMIN_API)
						throw new errors.InvalidTarget();
					return {
						audience: 'vrata-admin-api',
						scope: 'admin',
						// Less than the 30 seconds before expiry at which the console refreshes: every
						// request of the tests goes through a refresh, and reuse would revoke the grant.
						accessTokenTTL: 25,
						accessTokenFormat: 'jwt',
						jwt: { sign: { alg: 'ES256' } },
					};
				},
			},
		},
	});
	provider.proxy = true;
	provider.use(fetchLogout(realm));
	return provider;
}

/** Authenticator keys that are shown but not confirmed yet, by interaction. */
const enrolling = new Map<string, { person: Person; secret: string }>();

async function takeStep(
	provider: Provider,
	realm: Realm,
	uid: string,
	step: string,
	request: IncomingMessage,
	response: ServerResponse,
): Promise<Step | Refusal> {
	if (request.headers.origin !== ORIGINS.auth) return refuse(403, 'invalid_request');
	if (request.headers['content-type'] !== 'application/json')
		return refuse(415, 'invalid_request');
	const body = await readJson(request);
	const details = await provider.interactionDetails(request, response);
	if (details.uid !== uid) return refuse(400, 'interaction_expired');
	const finish = async (result: object, merge = false) => ({
		redirectTo: await provider.interactionResult(
			request,
			response,
			{ ...result },
			{
				mergeWithLastSubmission: merge,
			},
		),
	});
	const one = people.find(({ id }) => id === details.session?.accountId);
	const mfa = details.prompt.name === 'mfa' ? one : undefined;

	switch (step) {
		case 'password': {
			const input = passwordLoginSubmission.safeParse(body);
			if (!input.success) return refuse(400, 'invalid_request');
			if (input.data.email === UNDER_ATTACK && !solved(input.data.proof)) {
				return { ...refuse(403, 'challenge_required'), challenge: await askForWork() };
			}
			const found = findPerson(realm, input.data.email);
			if (found?.password !== input.data.password || !found.verified || found.disabled) {
				return refuse(401, 'invalid_credentials');
			}
			found.lastLoginAt = new Date().toISOString();
			return finish({ login: { accountId: found.id, amr: ['pwd'], acr: PASSWORD_ONLY } });
		}
		case 'totp/enroll': {
			if (mfa === undefined || mfa.totp !== undefined) return refuse(400, 'invalid_request');
			const started = startEnrollment(mfa);
			enrolling.set(uid, { person: mfa, secret: started.secret });
			return started;
		}
		case 'totp': {
			const input = totpRequest.safeParse(body);
			const secret = mfa?.totp ?? enrolling.get(uid)?.secret;
			if (!input.success || mfa === undefined || secret === undefined) {
				return refuse(400, 'invalid_request');
			}
			if (!checkCode(secret, input.data.code)) return refuse(401, 'invalid_credentials');
			mfa.totp = secret;
			enrolling.delete(uid);
			return finish({ login: { accountId: mfa.id, amr: ['pwd', 'otp'], acr: MFA } });
		}
		case 'register':
			return accountAction(realm, 'register', body);
		default:
			return refuse(404, 'not_found');
	}
}

function answer(response: ServerResponse, result: object): void {
	if ('status' in result && typeof result.status === 'number') {
		const { status, ...body } = result;
		send(response, status, body);
	} else {
		send(response, 200, result);
	}
}

export interface Idp {
	readonly publicListener: Server;
	readonly internalListener: Server;
}

export async function createIdp(): Promise<Idp> {
	const providers = new Map<string, Provider>();
	for (const realm of REALMS) providers.set(realm, await createProvider(realm));
	const realmOf = (slug: string | undefined) => REALMS.find((realm) => realm === slug);

	const guard =
		(handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>) =>
		(request: IncomingMessage, response: ServerResponse) => {
			handle(request, response).catch((error: unknown) => {
				if (response.headersSent) return response.end();
				if (error instanceof errors.SessionNotFound) {
					send(response, 400, { error: 'interaction_expired' });
					return undefined;
				}
				console.error('idp stand-in:', error);
				send(response, 500, { error: 'server_error' });
				return undefined;
			});
		};

	const publicListener = createServer(
		guard(async (request, response) => {
			const url = request.url ?? '/';
			const [, slug, rest = '/'] = /^\/realms\/([^/?]+)(\/.*)?$/.exec(url) ?? [];
			const realm = realmOf(slug);
			const provider = providers.get(slug ?? '');
			if (realm === undefined || provider === undefined) {
				send(response, 404, { error: 'not_found' });
				return;
			}
			const step =
				realm !== 'system' ? null : /^\/interaction\/([^/]+)\/api\/(.+)$/.exec(rest);
			if (step !== null) {
				const [, uid = '', name = ''] = step;
				answer(response, await takeStep(provider, realm, uid, name, request, response));
				return;
			}
			if (realm !== 'system' && !API_PATHS.has(rest) && !rest.startsWith('/api/v1/')) {
				send(response, 404, { error: 'not_found' });
				return;
			}
			const headless = /^\/api\/v1\/(.+)$/.exec(rest);
			if (headless !== null) {
				answer(response, await headlessStep(provider, realm, headless[1] ?? '', request));
				return;
			}
			// Mounted like in Express: the provider builds its addresses from `originalUrl`.
			Object.assign(request, { originalUrl: url, url: rest });
			await provider.callback()(request, response);
		}),
	);

	const internalListener = createServer(
		guard(async (request, response) => {
			const [, slug, area, rest = ''] =
				/^\/realms\/([^/]+)\/(interaction|account)\/?(.*)$/.exec(request.url ?? '') ?? [];
			const realm = realmOf(slug);
			const provider = providers.get(slug ?? '');
			if (realm !== 'system' || provider === undefined) {
				send(response, 404, { error: 'not_found' });
				return;
			}
			if (area === 'account') {
				answer(response, accountAction(realm, rest, await readJson(request)));
				return;
			}
			const details = await provider.interactionDetails(request, response);
			if (details.uid !== rest) {
				send(response, 400, { error: 'interaction_expired' });
				return;
			}
			const { client_id: clientId, login_hint: loginHint } = details.params;
			const client = await provider.Client.find(String(clientId));
			send(response, 200, {
				uid: details.uid,
				prompt: { name: details.prompt.name, reasons: details.prompt.reasons },
				client: { clientId: String(clientId), clientName: client?.clientName },
				params: typeof loginHint === 'string' ? { loginHint } : {},
				signUp: 'open',
			});
		}),
	);
	return { publicListener, internalListener };
}
