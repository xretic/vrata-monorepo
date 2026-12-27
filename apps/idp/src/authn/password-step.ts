// SPDX-License-Identifier: Apache-2.0
// The password step of a sign-in: limits, argon2 under the work limiter, audit. The login page and
// the headless API (ADR-0022) both go through it, so the rules cannot drift apart.

import type { FastifyReply } from 'fastify';
import type { InteractionServices, LoginEvent } from '../interaction/services.js';
import { BUSY } from './work-limiter.js';

export interface PasswordRefusal {
	readonly ok: false;
	readonly status: 401 | 429 | 503;
	readonly error: 'invalid_credentials' | 'rate_limited';
	readonly retryAfterSeconds?: number;
}
type PasswordStepResult =
	{ readonly ok: true; readonly userId: string; readonly signedInAt: number } | PasswordRefusal;

/** SEC-AUTH-05: 503, not 429. The server is busy; this client did nothing wrong. */
export const PASSWORD_WORK_BUSY: PasswordRefusal = Object.freeze({
	ok: false,
	status: 503,
	error: 'rate_limited',
	retryAfterSeconds: 1,
});

/** Runs argon2 work under the limiter; BUSY when the instance is saturated (A15). */
export function withPasswordWork<T>(
	deps: Pick<InteractionServices, 'passwordWork'>,
	task: () => Promise<T>,
): Promise<T | typeof BUSY> {
	return deps.passwordWork === undefined ? task() : deps.passwordWork.run(task);
}

export async function checkPassword(
	deps: Pick<InteractionServices, 'limits' | 'limited' | 'login' | 'passwords' | 'passwordWork'>,
	typed: { readonly email: string; readonly password: string },
	/** Where it comes from, as the audit log records it. */
	from: Omit<LoginEvent, 'outcome' | 'reason' | 'userId'> & { readonly clientId: string },
): Promise<PasswordStepResult> {
	const { realmId, clientId, headless } = from;
	const attempt = await deps.limits.signIn({
		realmId,
		subject: typed.email,
		address: from.ip,
		...(headless === true ? { site: clientId } : {}),
	});
	if (!attempt.allowed) {
		if (attempt.report) await deps.limited({ ...from, limit: 'sign_in' });
		return {
			ok: false,
			status: 429,
			error: 'rate_limited',
			retryAfterSeconds: attempt.retryAfterSeconds,
		};
	}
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
