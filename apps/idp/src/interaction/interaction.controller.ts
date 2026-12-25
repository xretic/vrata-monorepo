// SPDX-License-Identifier: Apache-2.0
// Interaction API on the public listener (B1.11): /realms/{realm}/interaction/{uid}/api/*.
// oidc-provider owns the interaction state; these handlers only record results. Failures are
// typed results with one of the contract's error codes, never exceptions with messages.

import {
	Body,
	Controller,
	Get,
	HttpCode,
	Inject,
	Param,
	Post,
	Req,
	Res,
	UseGuards,
} from '@nestjs/common';
import {
	CLIENT_ADDRESS_HEADER,
	clientAddress,
	emptyRequest,
	passwordLoginRequest,
	passwordResetComplete,
	passwordResetRequest,
	registerRequest,
	totpRequest,
	verifyEmailRequest,
	type EmailVerified,
	type PasswordChanged,
	type RegisterAccepted,
	type TotpEnrollment,
	type WeakPassword,
	type InteractionDetails,
	type InteractionError,
	type InteractionErrorCode,
	type InteractionRedirect,
} from '@vrata/contracts/interaction';
import type { RequestContext } from '@vrata/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { errors, type InteractionResults } from 'oidc-provider';
import { BUSY } from '../authn/work-limiter.js';
import { ACR, MFA_REASONS } from '../oidc/mfa.js';
import type { RealmProvider } from '../oidc/registry.js';
import type { LimitedAction, Refusal } from '../security/attempt-limits.js';
import { JsonOriginGuard } from './json-origin.guard.js';
import { INTERACTION_DEPS, type InteractionDeps, type LimitEvent } from './services.js';

type Details = Awaited<ReturnType<RealmProvider['provider']['interactionDetails']>>;
interface Loaded {
	readonly realm: RealmProvider;
	readonly details: Details;
}
interface Failure {
	readonly status: number;
	readonly error: InteractionErrorCode;
}

function fail(reply: FastifyReply, failure: Failure): InteractionError {
	void reply.status(failure.status);
	return { error: failure.error };
}

/** Runs argon2 work under the limiter; BUSY when the instance is saturated (A15). */
function withPasswordWork<T>(
	deps: InteractionDeps,
	task: () => Promise<T>,
): Promise<T | typeof BUSY> {
	return deps.passwordWork === undefined ? task() : deps.passwordWork.run(task);
}

function busy(reply: FastifyReply): InteractionError {
	// SEC-AUTH-05: 503, not 429. The server is busy; this client did nothing wrong.
	void reply.header('retry-after', '1');
	return fail(reply, { status: 503, error: 'rate_limited' });
}

function userAgentOf(request: FastifyRequest): Pick<RequestContext, 'userAgent'> {
	const userAgent = request.headers['user-agent'];
	return userAgent === undefined || userAgent === '' ? {} : { userAgent };
}

/**
 * The browser behind a call of the login app's server. Only for the internal listener, which
 * nobody else reaches (SEC-NET-02): on the public one anybody could send this header (SEC-NET-04).
 */
function forwardedClient(request: FastifyRequest): RequestContext {
	const address = clientAddress.safeParse(request.headers[CLIENT_ADDRESS_HEADER]);
	return { ...(address.success ? { ip: address.data } : {}), ...userAgentOf(request) };
}

/** SEC-AUTH-04: the same answer for every limit and account; says when to come back. */
async function limited(
	deps: InteractionDeps,
	reply: FastifyReply,
	refusal: Refusal,
	event: LimitEvent,
): Promise<InteractionError> {
	if (refusal.report) await deps.limited(event);
	void reply.header('retry-after', String(refusal.retryAfterSeconds));
	return fail(reply, { status: 429, error: 'rate_limited' });
}

/** Undefined when the action may go on, otherwise the answer. */
async function overLimit(
	deps: InteractionDeps,
	reply: FastifyReply,
	limit: LimitedAction,
	realmId: string,
	subject: string,
	client: RequestContext,
): Promise<InteractionError | undefined> {
	const result = await deps.limits.allow(limit, { realmId, subject, address: client.ip });
	return result.allowed ? undefined : limited(deps, reply, result, { realmId, limit, ...client });
}

/** A request parameter to show, dropped when it is longer than the contract allows. */
function shown(value: unknown, maxLength: number): string | undefined {
	return typeof value === 'string' && value.length <= maxLength ? value : undefined;
}

function stringList(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string')
		: [];
}

/** The signed-in account of an `mfa` interaction, or undefined in any other step. */
function mfaAccount(details: Details): string | undefined {
	return details.prompt.name === 'mfa' ? details.session?.accountId : undefined;
}

/** When the session behind an `mfa` step signed in; undefined if it is gone or changed hands. */
async function signedInAt(loaded: Loaded, accountId: string): Promise<number | undefined> {
	const uid = loaded.details.session?.uid;
	if (uid === undefined) return undefined;
	const session = await loaded.realm.provider.Session.findByUid(uid);
	return session?.accountId === accountId ? session.loginTs : undefined;
}

/** Loads the interaction named by the cookie and checks it is the one in the path. */
async function loadInteraction(
	deps: InteractionDeps,
	realmSlug: string,
	uid: string,
	request: FastifyRequest,
	reply: FastifyReply,
): Promise<Loaded | Failure> {
	const realm = await deps.registry.get(realmSlug);
	if (realm === undefined) return { status: 404, error: 'not_found' };
	let details: Details;
	try {
		details = await realm.provider.interactionDetails(request.raw, reply.raw);
	} catch (error) {
		// Missing, expired or tampered interaction cookie. Anything else is a real failure.
		if (error instanceof errors.SessionNotFound)
			return { status: 400, error: 'interaction_expired' };
		throw error;
	}
	if (details.uid !== uid) return { status: 400, error: 'interaction_expired' };
	return { realm, details };
}

async function finish(
	loaded: Loaded,
	request: FastifyRequest,
	reply: FastifyReply,
	result: InteractionResults,
	merge: boolean,
): Promise<InteractionRedirect> {
	const redirectTo = await loaded.realm.provider.interactionResult(
		request.raw,
		reply.raw,
		result,
		{
			mergeWithLastSubmission: merge,
		},
	);
	return { redirectTo };
}

@Controller('realms/:realm/interaction/:uid/api')
@UseGuards(JsonOriginGuard)
export class InteractionController {
	readonly #deps: InteractionDeps;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#deps = deps;
	}

	@Post('password')
	@HttpCode(200)
	async password(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<InteractionRedirect | InteractionError> {
		const input = passwordLoginRequest.safeParse(body);
		if (!input.success) return fail(reply, { status: 400, error: 'invalid_request' });
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		if (loaded.details.prompt.name !== 'login')
			return fail(reply, { status: 400, error: 'invalid_request' });

		const realmId = loaded.realm.realmId;
		const client = { ip: request.ip, ...userAgentOf(request) };
		const context = {
			realmId,
			clientId: String(loaded.details.params['client_id']),
			...client,
		};
		const attempt = await this.#deps.limits.signIn({
			realmId,
			subject: input.data.email,
			address: request.ip,
		});
		if (!attempt.allowed) {
			return limited(this.#deps, reply, attempt, { realmId, limit: 'sign_in', ...client });
		}
		const result = await withPasswordWork(this.#deps, () =>
			this.#deps.passwords.authenticate(realmId, input.data.email, input.data.password),
		);
		if (result === BUSY) {
			await attempt.cancelled();
			return busy(reply);
		}
		if (!result.ok) {
			await attempt.failed();
			await this.#deps.login({
				...context,
				outcome: 'failure',
				reason: result.reason,
				...(result.userId === undefined ? {} : { userId: result.userId }),
			});
			// SEC-AUTH-03: one status and body for every reason.
			return fail(reply, { status: 401, error: 'invalid_credentials' });
		}
		await attempt.succeeded();
		await this.#deps.login({ ...context, outcome: 'success', userId: result.userId });
		// SEC-AUTH-07: the sign-in counts from before the check. Without `ts` oidc-provider takes the
		// time the browser comes back, so a password checked before a reset would sign in after it.
		const login = {
			accountId: result.userId,
			amr: ['pwd'],
			acr: ACR.singleFactor,
			ts: result.signedInAt,
		};
		return finish(loaded, request, reply, { login }, false);
	}

	/** B1.16: the second step of a login; the account is the one the first step signed in. */
	@Post('totp')
	@HttpCode(200)
	async totp(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<InteractionRedirect | InteractionError> {
		const input = totpRequest.safeParse(body);
		if (!input.success) return fail(reply, { status: 400, error: 'invalid_request' });
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		const accountId = mfaAccount(loaded.details);
		if (accountId === undefined) return fail(reply, { status: 400, error: 'invalid_request' });
		const ts = await signedInAt(loaded, accountId);
		if (ts === undefined) return fail(reply, { status: 400, error: 'interaction_expired' });
		const result = await this.#deps.totp.attempt(
			loaded.realm.realmId,
			accountId,
			input.data.code,
			ts,
			{ ip: request.ip, ...userAgentOf(request) },
		);
		if (!result.ok) {
			if (result.reason === 'revoked')
				return fail(reply, { status: 400, error: 'interaction_expired' });
			if (result.reason === 'rate_limited')
				return fail(reply, { status: 429, error: 'rate_limited' });
			if (result.reason === 'not_enrolled')
				return fail(reply, { status: 400, error: 'invalid_request' });
			return fail(reply, { status: 401, error: 'invalid_credentials' });
		}
		const amr = [...new Set([...stringList(loaded.details.session?.amr ?? ['pwd']), 'otp'])];
		// SEC-SESS-05: the second factor adds to the sign-in, it does not start a new one. Without
		// `ts` oidc-provider would count the absolute session limit and `auth_time` from now.
		return finish(
			loaded,
			request,
			reply,
			{ login: { accountId, amr, acr: ACR.mfa, ts } },
			false,
		);
	}

	/** B1.16: starts setting up an authenticator app when the realm requires one and none exists. */
	@Post('totp/enroll')
	@HttpCode(200)
	async enrollTotp(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<TotpEnrollment | InteractionError> {
		if (!emptyRequest.safeParse(body).success) {
			return fail(reply, { status: 400, error: 'invalid_request' });
		}
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		const accountId = mfaAccount(loaded.details);
		if (
			accountId === undefined ||
			!loaded.details.prompt.reasons.includes(MFA_REASONS.enroll)
		) {
			return fail(reply, { status: 400, error: 'invalid_request' });
		}
		const ts = await signedInAt(loaded, accountId);
		if (ts === undefined) return fail(reply, { status: 400, error: 'interaction_expired' });
		const started = await this.#deps.totp.enroll(loaded.realm.realmId, realm, accountId, ts);
		if (!started.ok) return fail(reply, { status: 400, error: 'invalid_request' });
		return { secret: started.secret, uri: started.uri };
	}

	@Post('register')
	@HttpCode(200)
	async register(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<RegisterAccepted | WeakPassword | InteractionError> {
		const input = registerRequest.safeParse(body);
		if (!input.success) return fail(reply, { status: 400, error: 'invalid_request' });
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		if (loaded.details.prompt.name !== 'login')
			return fail(reply, { status: 400, error: 'invalid_request' });
		const { realmId, settings } = loaded.realm;
		const { email, password } = input.data;
		const client = { ip: request.ip, ...userAgentOf(request) };
		const refused = await overLimit(this.#deps, reply, 'register', realmId, email, client);
		if (refused !== undefined) return refused;
		const outcome = await withPasswordWork(this.#deps, () =>
			this.#deps.registration.register({ realmId, settings, email, password, ...client }),
		);
		if (outcome === BUSY) return busy(reply);
		if (outcome.ok) return { result: 'check_inbox' };
		if (outcome.reason === 'weak_password') {
			void reply.status(400);
			return { error: 'weak_password', reason: outcome.detail };
		}
		// Registration closed (or a realm policy an admin must fix): the step does not exist here.
		return fail(reply, { status: 404, error: 'not_found' });
	}

	@Post('consent')
	@HttpCode(200)
	async consent(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<InteractionRedirect | InteractionError> {
		if (!emptyRequest.safeParse(body).success)
			return fail(reply, { status: 400, error: 'invalid_request' });
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		const { details } = loaded;
		const accountId = details.session?.accountId;
		if (details.prompt.name !== 'consent' || accountId === undefined) {
			return fail(reply, { status: 400, error: 'invalid_request' });
		}
		const { Grant } = loaded.realm.provider;
		const grant =
			details.grantId === undefined
				? new Grant({ accountId, clientId: String(details.params['client_id']) })
				: await Grant.find(details.grantId);
		if (grant === undefined) return fail(reply, { status: 400, error: 'interaction_expired' });
		// Grant exactly what the prompt says is missing, nothing more.
		const missing = details.prompt.details;
		const scopes = stringList(missing['missingOIDCScope']);
		if (scopes.length > 0) grant.addOIDCScope(scopes.join(' '));
		const claims = stringList(missing['missingOIDCClaims']);
		if (claims.length > 0) grant.addOIDCClaims(claims);
		const resources = missing['missingResourceScopes'];
		if (typeof resources === 'object' && resources !== null) {
			for (const [indicator, resourceScopes] of Object.entries(resources)) {
				const list = stringList(resourceScopes);
				if (list.length > 0) grant.addResourceScope(indicator, list.join(' '));
			}
		}
		const grantId = await grant.save();
		return finish(loaded, request, reply, { consent: { grantId } }, true);
	}

	@Post('abort')
	@HttpCode(200)
	async abort(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<InteractionRedirect | InteractionError> {
		if (!emptyRequest.safeParse(body).success)
			return fail(reply, { status: 400, error: 'invalid_request' });
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		return finish(
			loaded,
			request,
			reply,
			{ error: 'access_denied', error_description: 'End-User aborted interaction' },
			false,
		);
	}
}

/**
 * Internal listener only (SEC-NET-02): the login app's server fetches what to render,
 * forwarding the browser's interaction cookie.
 */
@Controller('realms/:realm/interaction/:uid')
export class InteractionDetailsController {
	readonly #deps: InteractionDeps;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#deps = deps;
	}

	@Get()
	async details(
		@Param('realm') realm: string,
		@Param('uid') uid: string,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<InteractionDetails | InteractionError> {
		const loaded = await loadInteraction(this.#deps, realm, uid, request, reply);
		if ('error' in loaded) return fail(reply, loaded);
		const { details } = loaded;
		const clientId = String(details.params['client_id']);
		const client = await loaded.realm.provider.Client.find(clientId);
		// Longer than the contract: the login app would refuse the whole answer.
		const scope = shown(details.params['scope'], 2_048);
		const loginHint = shown(details.params['login_hint'], 254);
		return {
			uid: details.uid,
			prompt: {
				name: details.prompt.name,
				reasons: details.prompt.reasons,
				missingScopes: stringList(details.prompt.details['missingOIDCScope']),
				missingClaims: stringList(details.prompt.details['missingOIDCClaims']),
			},
			client: {
				clientId,
				...(typeof client?.clientName === 'string'
					? { clientName: client.clientName }
					: {}),
			},
			params: {
				...(scope === undefined ? {} : { scope }),
				...(loginHint === undefined ? {} : { loginHint }),
			},
		};
	}
}

/**
 * Internal listener: account actions the login app's server performs for links from e-mails
 * (B1.14). The token arrives in the body, never in a URL this service logs.
 */
@Controller('realms/:realm/account')
export class AccountController {
	readonly #deps: InteractionDeps;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#deps = deps;
	}

	@Post('verify-email')
	@HttpCode(200)
	async verifyEmail(
		@Param('realm') realmSlug: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<EmailVerified | InteractionError> {
		const input = verifyEmailRequest.safeParse(body);
		if (!input.success) return fail(reply, { status: 400, error: 'invalid_request' });
		const realm = await this.#deps.registry.get(realmSlug);
		if (realm === undefined) return fail(reply, { status: 404, error: 'not_found' });
		const { realmId } = realm;
		const { token, password } = input.data;
		const client = forwardedClient(request);
		const refused = await overLimit(this.#deps, reply, 'link', realmId, token, client);
		if (refused !== undefined) return refused;
		const result = await withPasswordWork(this.#deps, () =>
			this.#deps.emailVerification.verify({ realmId, token, password, request: client }),
		);
		if (result === BUSY) return busy(reply);
		if (result.ok) return { result: 'email_verified' };
		// Only somebody with a valid link gets this answer, so it tells nobody else about an account.
		if (result.reason === 'wrong_password')
			return fail(reply, { status: 401, error: 'invalid_credentials' });
		// Unknown, used, expired and foreign tokens look the same (SEC-AUTH-03).
		return fail(reply, { status: 400, error: 'invalid_token' });
	}

	/** B1.15: the same answer whether or not the address has an account (SEC-AUTH-03). */
	@Post('password-reset/request')
	@HttpCode(200)
	async requestPasswordReset(
		@Param('realm') realmSlug: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<RegisterAccepted | InteractionError> {
		const input = passwordResetRequest.safeParse(body);
		if (!input.success) return fail(reply, { status: 400, error: 'invalid_request' });
		const realm = await this.#deps.registry.get(realmSlug);
		if (realm === undefined) return fail(reply, { status: 404, error: 'not_found' });
		const { realmId } = realm;
		const { email } = input.data;
		const client = forwardedClient(request);
		const refused = await overLimit(this.#deps, reply, 'reset', realmId, email, client);
		if (refused !== undefined) return refused;
		await this.#deps.passwordReset.request(realmId, email, client);
		return { result: 'check_inbox' };
	}

	/** B1.15: SEC-AUTH-06 (single-use 30-minute token), SEC-AUTH-07 (revokes everything). */
	@Post('password-reset/complete')
	@HttpCode(200)
	async completePasswordReset(
		@Param('realm') realmSlug: string,
		@Body() body: unknown,
		@Req() request: FastifyRequest,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<PasswordChanged | WeakPassword | InteractionError> {
		const input = passwordResetComplete.safeParse(body);
		if (!input.success) return fail(reply, { status: 400, error: 'invalid_request' });
		const realm = await this.#deps.registry.get(realmSlug);
		if (realm === undefined) return fail(reply, { status: 404, error: 'not_found' });
		const { realmId, settings } = realm;
		const { token, password } = input.data;
		const client = forwardedClient(request);
		const refused = await overLimit(this.#deps, reply, 'link', realmId, token, client);
		if (refused !== undefined) return refused;
		const outcome = await withPasswordWork(this.#deps, () =>
			this.#deps.passwordReset.complete({
				realmId,
				settings,
				token,
				password,
				request: client,
			}),
		);
		if (outcome === BUSY) return busy(reply);
		if (outcome.ok) return { result: 'password_changed' };
		if (outcome.reason === 'weak_password') {
			void reply.status(400);
			return { error: 'weak_password', reason: outcome.detail };
		}
		if (outcome.reason === 'invalid_token')
			return fail(reply, { status: 400, error: 'invalid_token' });
		// A realm policy an admin must fix: nothing the user can do.
		return fail(reply, { status: 404, error: 'not_found' });
	}
}
