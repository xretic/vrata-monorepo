// SPDX-License-Identifier: Apache-2.0
// The password step of a sign-in: limits, argon2 under the work limiter, audit. The login page and
// the headless API (ADR-0022) both go through it, so the rules cannot drift apart.

import type { ChallengeRequired, WorkChallenge, WorkProof } from '@vrata/contracts/interaction';
import type { FastifyReply } from 'fastify';
import type { InteractionServices, LimitEvent, LoginEvent } from '../interaction/services.js';
import type { LimitedAction, ProofNeeded, Refusal } from '../security/attempt-limits.js';
import { BUSY } from './work-limiter.js';

export interface PasswordRefusal {
	readonly ok: false;
	readonly status: 401 | 429 | 503;
	readonly error: 'invalid_credentials' | 'rate_limited';
	readonly retryAfterSeconds?: number;
}
/** Only for browsers: the headless API has nobody to ask (ADR-0022). */
export interface ChallengeRefusal {
	readonly ok: false;
	readonly status: 403;
	readonly error: 'challenge_required';
	readonly challenge: WorkChallenge;
}
interface SignedIn {
	readonly ok: true;
	readonly userId: string;
	readonly signedInAt: number;
}

/** SEC-AUTH-05: 503, not 429. The server is busy; this client did nothing wrong. */
export const PASSWORD_WORK_BUSY: PasswordRefusal = Object.freeze({
	ok: false,
	status: 503,
	error: 'rate_limited',
	retryAfterSeconds: 1,
});

/** SEC-AUTH-08: too many wrong codes; the factor is locked for the rest of the window. */
export const factorLocked = (retryAfterSeconds: number): PasswordRefusal => ({
	ok: false,
	status: 429,
	error: 'rate_limited',
	retryAfterSeconds,
});

/** Runs argon2 work under the limiter; BUSY when the instance is saturated (A15). */
export function withPasswordWork<T>(
	deps: Pick<InteractionServices, 'passwordWork'>,
	task: () => Promise<T>,
): Promise<T | typeof BUSY> {
	return deps.passwordWork === undefined ? task() : deps.passwordWork.run(task);
}

/** SEC-AUTH-04: the same answer for every limit and account; says when to come back. */
async function overLimit(
	deps: Pick<InteractionServices, 'limited'>,
	refusal: Refusal,
	event: LimitEvent,
): Promise<PasswordRefusal> {
	if (refusal.report) await deps.limited(event);
	return {
		ok: false,
		status: 429,
		error: 'rate_limited',
		retryAfterSeconds: refusal.retryAfterSeconds,
	};
}

/** SEC-API-05: what a site says about addresses counts for that site only. */
const siteOf = ({ headless, clientId }: Pick<LimitEvent, 'headless' | 'clientId'>) =>
	headless === true && clientId !== undefined ? { site: clientId } : {};

const attemptOf = (subject: string, from: Omit<LimitEvent, 'limit'>) => ({
	realmId: from.realmId,
	subject,
	address: from.ip,
	...siteOf(from),
});

const NO_WAY_TO_ASK = { reason: 'limit', retryAfterSeconds: 60 } as const;

/** SEC-AUTH-04: the answer to a browser, which may be a proof of work to do. */
async function refuse(
	deps: Pick<InteractionServices, 'limited' | 'challenges'>,
	refusal: Refusal | ProofNeeded,
	what: Parameters<InteractionServices['challenges']['create']>[0],
	event: LimitEvent,
): Promise<PasswordRefusal | ChallengeRefusal> {
	if (refusal.reason === 'limit') return overLimit(deps, refusal, event);
	if (refusal.report) await deps.limited({ ...event, challenged: true });
	return {
		ok: false,
		status: 403,
		error: 'challenge_required',
		challenge: deps.challenges.create(what),
	};
}

/** For the headless API and for links. Undefined when the action may go on. */
export async function checkLimit(
	deps: Pick<InteractionServices, 'limits' | 'limited'>,
	limit: LimitedAction,
	subject: string,
	from: Omit<LimitEvent, 'limit'>,
): Promise<PasswordRefusal | undefined> {
	const result = await deps.limits.allow(limit, attemptOf(subject, from));
	if (result.allowed) return undefined;
	// Links and the headless API are never asked for a proof; if they were, it would be a refusal.
	const refusal = result.reason === 'limit' ? result : { ...result, ...NO_WAY_TO_ASK };
	return overLimit(deps, refusal, { ...from, limit });
}

/** For the forms that a browser sends: may ask it for a proof of work. */
export async function checkBrowser(
	deps: Pick<InteractionServices, 'limits' | 'limited' | 'challenges'>,
	limit: LimitedAction,
	subject: string,
	from: Omit<LimitEvent, 'limit'>,
	proof: WorkProof | undefined,
): Promise<PasswordRefusal | ChallengeRefusal | undefined> {
	const what = { action: limit, realmId: from.realmId, subject };
	const result = await deps.limits.allow(limit, attemptOf(subject, from), () =>
		deps.challenges.accept(what, proof),
	);
	return result.allowed ? undefined : refuse(deps, result, what, { ...from, limit });
}

export async function checkPassword(
	deps: Pick<
		InteractionServices,
		'limits' | 'limited' | 'login' | 'passwords' | 'passwordWork' | 'challenges'
	>,
	typed: {
		readonly email: string;
		readonly password: string;
		readonly proof?: WorkProof | undefined;
	},
	/** Where it comes from, as the audit log records it. */
	from: Omit<LoginEvent, 'outcome' | 'reason' | 'userId'> & { readonly clientId: string },
): Promise<SignedIn | PasswordRefusal | ChallengeRefusal> {
	const { realmId } = from;
	const what = { action: 'sign_in', realmId, subject: typed.email };
	const attempt = await deps.limits.signIn(attemptOf(typed.email, from), () =>
		deps.challenges.accept(what, typed.proof),
	);
	if (!attempt.allowed) return refuse(deps, attempt, what, { ...from, limit: 'sign_in' });
	const result = await withPasswordWork(deps, () =>
		deps.passwords.authenticate(realmId, typed.email, typed.password),
	);
	if (result === BUSY) {
		await attempt.cancelled();
		return PASSWORD_WORK_BUSY;
	}
	if (!result.ok) {
		await attempt.failed();
		await deps.login({
			...from,
			outcome: 'failure',
			reason: result.reason,
			...(result.userId === undefined ? {} : { userId: result.userId }),
		});
		// SEC-AUTH-03: one status and body for every reason.
		return { ok: false, status: 401, error: 'invalid_credentials' };
	}
	await attempt.succeeded();
	await deps.login({ ...from, outcome: 'success', userId: result.userId });
	return { ok: true, userId: result.userId, signedInAt: result.signedInAt };
}

/** The answer that asks a browser for a proof of work. */
export function askForProof(
	reply: FastifyReply,
	{ status, error, challenge: work }: ChallengeRefusal,
): ChallengeRequired {
	void reply.status(status);
	return { error, challenge: work };
}

/** The answer to a refused password. */
export function refusePassword(
	reply: FastifyReply,
	refusal: PasswordRefusal,
): { readonly error: PasswordRefusal['error'] } {
	void reply.status(refusal.status);
	if (refusal.retryAfterSeconds !== undefined)
		void reply.header('retry-after', String(refusal.retryAfterSeconds));
	return { error: refusal.error };
}
