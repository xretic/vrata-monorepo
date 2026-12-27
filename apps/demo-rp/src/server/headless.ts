// SPDX-License-Identifier: Apache-2.0
// Sign-in, registration and password reset with our own forms: this server calls Vrata's API with the
// client credentials, the browser never does. See README.md, "Your own forms".
import 'server-only';

import { headers } from 'next/headers';
import * as oidc from 'openid-client';
import { z } from 'zod';
import { refusal, type AccountAnswer } from '../account-answer';
import { getConfig } from './config';
import { endSession, readSession, startSession } from './session';
import { redeemCode } from './vrata';

const success = {
	code: z.object({ authorization_code: z.string() }),
	key: z.object({ secret: z.string() }),
	done: z.object({ result: z.enum(['check_inbox', 'email_verified', 'password_changed']) }),
};
const secondFactor = z.object({
	error: z.literal('insufficient_authorization'),
	auth_session: z.string(),
	second_factor: z.enum(['verify', 'enroll']),
});
const refused = z.object({ error: refusal });

/**
 * The address our own proxy saw, for Vrata's limits: the last entry, because the browser can write the ones
 * before it. Without a proxy it can write them all, so let nobody reach this server around the proxy.
 */
async function userIp(): Promise<string> {
	return (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
}

/** No organization in the request: Vrata knows it from the credentials. */
async function call(path: string, body: Readonly<Record<string, string>>) {
	const { issuer, clientId, clientSecret } = getConfig();
	const credentials = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret.reveal())}`;
	const response = await fetch(`${issuer}/api/v1/${path}`, {
		method: 'POST',
		headers: {
			Authorization: `Basic ${Buffer.from(credentials).toString('base64')}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({ ...body, user_ip: await userIp() }),
		redirect: 'error',
		cache: 'no-store',
		signal: AbortSignal.timeout(10_000),
	});
	const answer: unknown = await response.json();
	return { ok: response.ok, status: response.status, answer };
}
type Reply = Awaited<ReturnType<typeof call>>;

/** `invalid_client` and the like are faults of ours: for the log, not for the person. */
function refuse({ status, answer }: Reply): AccountAnswer {
	const known = refused.safeParse(answer);
	if (!known.success) throw new Error(`Vrata answered ${String(status)}`);
	return { error: known.data.error };
}

async function finish(reply: Reply, codeVerifier: string): Promise<AccountAnswer> {
	const { authorization_code: code } = success.code.parse(reply.answer);
	await startSession({ signedIn: await redeemCode(code, codeVerifier) });
	return { redirectTo: '/' };
}

export async function signIn(input: { email: string; password: string }): Promise<AccountAnswer> {
	const codeVerifier = oidc.randomPKCECodeVerifier();
	const reply = await call('sign-in', {
		...input,
		scope: 'openid profile email offline_access',
		code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
		code_challenge_method: 'S256',
	});
	if (reply.ok) return finish(reply, codeVerifier);
	const second = secondFactor.safeParse(reply.answer);
	if (!second.success) return refuse(reply);

	const { auth_session: authSession, second_factor: step } = second.data;
	await startSession({ secondStep: { authSession, codeVerifier } });
	if (step === 'verify') return { codeNeeded: true };
	const enrollment = await call('sign-in/totp/enroll', { auth_session: authSession });
	if (!enrollment.ok) return refuse(enrollment);
	return { codeNeeded: true, key: success.key.parse(enrollment.answer).secret };
}

export async function confirmCode({ code }: { code: string }): Promise<AccountAnswer> {
	const session = await readSession();
	if (session === undefined || !('secondStep' in session)) return { error: 'invalid_session' };
	const { authSession, codeVerifier } = session.secondStep;
	const reply = await call('sign-in/totp', { auth_session: authSession, code });
	if (reply.ok) return finish(reply, codeVerifier);
	const answer = refuse(reply);
	if ('error' in answer && answer.error === 'invalid_session') await endSession();
	return answer;
}

/** Registration and password reset. Show the answers as they are: they never say who has an account. */
export async function accountStep(
	path: 'register' | 'verify-email' | 'password-reset/request' | 'password-reset/complete',
	input: Readonly<Record<string, string>>,
): Promise<AccountAnswer> {
	const reply = await call(path, input);
	return reply.ok ? { done: success.done.parse(reply.answer).result } : refuse(reply);
}
