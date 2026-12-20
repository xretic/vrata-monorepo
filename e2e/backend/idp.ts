// SPDX-License-Identifier: Apache-2.0
// Stand-in for apps/idp until it can run in CI (B0.6): the same `oidc-provider`, the same routes,
// cookies and API contracts, with people and tokens in memory. What it leaves out: rate limits,
// password hashing, audit, and everything else that its own tests cover.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  emptyRequest,
  passwordLoginRequest,
  passwordResetComplete,
  passwordResetRequest,
  registerRequest,
  totpRequest,
  verifyEmailRequest,
  type InteractionErrorCode,
} from '@vrata/contracts/interaction';
import { exportJWK, generateKeyPair } from 'jose';
import Provider, { errors, interactionPolicy, type KoaContextWithOIDC } from 'oidc-provider';
import {
  checkCode,
  findPerson,
  people,
  register,
  sendLink,
  startEnrollment,
  takeLink,
  type Person,
} from './directory.ts';
import { readJson, send } from './http.ts';
import { ORIGINS, readGenerated, REALMS, type Realm } from './settings.ts';

const generated = readGenerated();
const MFA = 'vrata:loa:2';
const PASSWORD_ONLY = 'vrata:loa:1';
const ADMIN_API = 'urn:vrata:admin-api';

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];

/** One key per algorithm, like a new realm. */
async function signingKeys() {
  const keys = [];
  for (const alg of ['RS256', 'ES256']) {
    const { privateKey } = await generateKeyPair(alg, { extractable: true });
    keys.push({ ...(await exportJWK(privateKey)), alg, use: 'sig', kid: `test-${alg}` });
  }
  return keys;
}

/** The `mfa` step between sign-in and consent (apps/idp/src/oidc/mfa.ts). */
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
    redirect_uris: [`${ORIGINS.demo}/auth/callback`],
    post_logout_redirect_uris: [`${ORIGINS.demo}/`],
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
  const provider = new Provider(`${ORIGINS.auth}/realms/${realm}`, {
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
          if (realm !== 'system' || resource !== ADMIN_API) throw new errors.InvalidTarget();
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
  return provider;
}

type Step = { redirectTo: string } | { result: string } | { secret: string; uri: string };
interface Refusal {
  readonly status: number;
  readonly error: InteractionErrorCode;
  readonly reason?: string;
}
const refuse = (status: number, error: InteractionErrorCode): Refusal => ({ status, error });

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
  if (request.headers['content-type'] !== 'application/json') return refuse(415, 'invalid_request');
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
      const input = passwordLoginRequest.safeParse(body);
      if (!input.success) return refuse(400, 'invalid_request');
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
    case 'register': {
      const input = registerRequest.safeParse(body);
      if (!input.success) return refuse(400, 'invalid_request');
      if (realm === 'system') return refuse(404, 'not_found');
      const weak = weakness(input.data.password);
      if (weak !== undefined) return { ...refuse(400, 'weak_password'), reason: weak };
      if (findPerson(realm, input.data.email) === undefined) {
        sendLink(register(realm, input.data.email, input.data.password), 'verify-email');
      }
      return { result: 'check_inbox' };
    }
    case 'consent': {
      if (details.prompt.name !== 'consent' || one === undefined) {
        return refuse(400, 'invalid_request');
      }
      const found =
        details.grantId === undefined ? undefined : await provider.Grant.find(details.grantId);
      const grant =
        found ??
        new provider.Grant({ accountId: one.id, clientId: String(details.params['client_id']) });
      const missing = details.prompt.details;
      grant.addOIDCScope(strings(missing['missingOIDCScope']).join(' '));
      grant.addOIDCClaims(strings(missing['missingOIDCClaims']));
      for (const [resource, scopes] of Object.entries(missing['missingResourceScopes'] ?? {})) {
        grant.addResourceScope(resource, strings(scopes).join(' '));
      }
      return finish({ consent: { grantId: await grant.save() } }, true);
    }
    case 'abort':
      if (!emptyRequest.safeParse(body).success) return refuse(400, 'invalid_request');
      return finish({ error: 'access_denied', error_description: 'End-User aborted interaction' });
    default:
      return refuse(404, 'not_found');
  }
}

function weakness(candidate: string): string | undefined {
  if (candidate.length < 15) return 'too_short';
  return candidate.startsWith('password') ? 'blocklisted' : undefined;
}

function accountAction(realm: Realm, action: string, body: unknown): Step | Refusal {
  switch (action) {
    case 'verify-email': {
      const { token } = verifyEmailRequest.parse(body);
      const one = takeLink(realm, 'verify-email', token, true);
      if (one === undefined) return refuse(400, 'invalid_token');
      one.verified = true;
      return { result: 'email_verified' };
    }
    case 'password-reset/request': {
      const one = findPerson(realm, passwordResetRequest.parse(body).email);
      if (one !== undefined) sendLink(one, 'reset-password');
      return { result: 'check_inbox' };
    }
    case 'password-reset/complete': {
      const input = passwordResetComplete.parse(body);
      const weak = weakness(input.password);
      const one = takeLink(realm, 'reset-password', input.token, weak === undefined);
      if (one === undefined) return refuse(400, 'invalid_token');
      if (weak !== undefined) return { ...refuse(400, 'weak_password'), reason: weak };
      one.password = input.password;
      return { result: 'password_changed' };
    }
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
      const step = /^\/interaction\/([^/]+)\/api\/(.+)$/.exec(rest);
      if (step !== null) {
        const [, uid = '', name = ''] = step;
        answer(response, await takeStep(provider, realm, uid, name, request, response));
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
        /^\/realms\/([^/]+)\/(interaction|account)\/(.+)$/.exec(request.url ?? '') ?? [];
      const realm = realmOf(slug);
      const provider = providers.get(slug ?? '');
      if (realm === undefined || provider === undefined) {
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
      const { client_id: clientId, scope, login_hint: loginHint } = details.params;
      const client = await provider.Client.find(String(clientId));
      send(response, 200, {
        uid: details.uid,
        prompt: {
          name: details.prompt.name,
          reasons: details.prompt.reasons,
          missingScopes: strings(details.prompt.details['missingOIDCScope']),
          missingClaims: strings(details.prompt.details['missingOIDCClaims']),
        },
        client: { clientId: String(clientId), clientName: client?.clientName },
        params: {
          ...(typeof scope === 'string' ? { scope } : {}),
          ...(typeof loginHint === 'string' ? { loginHint } : {}),
        },
      });
    }),
  );
  return { publicListener, internalListener };
}
