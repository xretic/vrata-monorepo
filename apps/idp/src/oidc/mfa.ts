// SPDX-License-Identifier: Apache-2.0
// The `mfa` interaction prompt (B1.16, docs/architecture/mfa.md "Integration with oidc-provider").
// It follows `login`: once a session has an account, a second factor is due when the session's
// `amr` has no `otp` yet and either the user has a confirmed factor, the realm requires MFA (the
// `system` realm always does, SEC-AUTH-11) or the client asked for `acr_values=vrata:loa:2`.

import { interactionPolicy, type KoaContextWithOIDC } from 'oidc-provider';

/** `acr` values (docs/architecture/mfa.md "Step-up and claims"). */
export const ACR = Object.freeze({ singleFactor: 'vrata:loa:1', mfa: 'vrata:loa:2' });

/** Reasons the login app sees in `prompt.reasons` of an `mfa` interaction. */
export const MFA_REASONS = Object.freeze({
	verify: 'mfa_required',
	enroll: 'mfa_enrollment_required',
});

export interface MfaPolicy {
	/** The realm requires a second factor for every user. */
	readonly required: boolean;
	/** Whether the account has a confirmed second factor. */
	hasFactor(accountId: string): Promise<boolean>;
}

type Due = 'verify' | 'enroll' | undefined;

/** What an account that has only given its password still has to do. */
export async function secondFactorDue(
	policy: MfaPolicy,
	accountId: string,
	requested = false,
): Promise<Due> {
	if (await policy.hasFactor(accountId)) return 'verify';
	return policy.required || requested ? 'enroll' : undefined;
}

function requestedMfa(ctx: KoaContextWithOIDC): boolean {
	const values = ctx.oidc.params?.['acr_values'];
	return typeof values === 'string' && values.split(' ').includes(ACR.mfa);
}

/** One lookup per request, shared by both checks. */
function dueFor(policy: MfaPolicy) {
	const cache = new WeakMap<KoaContextWithOIDC, Promise<Due>>();
	return (ctx: KoaContextWithOIDC): Promise<Due> => {
		let due = cache.get(ctx);
		if (due === undefined) {
			due = (async (): Promise<Due> => {
				const { accountId, amr } = ctx.oidc.session ?? {};
				// Without an account the login prompt runs first.
				if (accountId === undefined || amr?.includes('otp') === true) return undefined;
				return secondFactorDue(policy, accountId, requestedMfa(ctx));
			})();
			cache.set(ctx, due);
		}
		return due;
	};
}

export function mfaPrompt(policy: MfaPolicy): interactionPolicy.Prompt {
	const due = dueFor(policy);
	const { Check, Prompt } = interactionPolicy;
	return new Prompt(
		{ name: 'mfa', requestable: false },
		new Check(MFA_REASONS.verify, 'A second factor is required', async (ctx) =>
			(await due(ctx)) === 'verify' ? Check.REQUEST_PROMPT : Check.NO_NEED_TO_PROMPT,
		),
		new Check(MFA_REASONS.enroll, 'A second factor must be set up', async (ctx) =>
			(await due(ctx)) === 'enroll' ? Check.REQUEST_PROMPT : Check.NO_NEED_TO_PROMPT,
		),
	);
}

/**
 * oidc-provider's login and consent prompts with `mfa` between them. SEC-SESS-05: a session older
 * than `maxAgeSeconds` asks for a new sign-in. Its TTL alone cannot end it: oidc-provider needs a
 * TTL of at least a second and renews it on every request. SEC-AUTH-07: so does a session whose
 * account is gone, disabled or was signed out everywhere since (accounts.ts); oidc-provider would
 * otherwise go on without an account and fail later.
 */
export function interactionPolicyWith(
	policy: MfaPolicy | undefined,
	maxAgeSeconds: number,
): interactionPolicy.DefaultPolicy {
	const { Check } = interactionPolicy;
	const prompts = interactionPolicy.base();
	prompts.get('login')?.checks.add(
		// The error is what prompt=none answers; a check added later does not inherit the prompt's.
		new Check('session_expired', 'The session expired', 'login_required', (ctx) => {
			const loginTs = ctx.oidc.session?.loginTs;
			return typeof loginTs === 'number' && Date.now() / 1000 - loginTs >= maxAgeSeconds
				? Check.REQUEST_PROMPT
				: Check.NO_NEED_TO_PROMPT;
		}),
	);
	prompts
		.get('login')
		?.checks.add(
			new Check(
				'session_revoked',
				'The session is no longer valid',
				'login_required',
				(ctx) =>
					ctx.oidc.session?.accountId !== undefined && ctx.oidc.account === undefined
						? Check.REQUEST_PROMPT
						: Check.NO_NEED_TO_PROMPT,
			),
		);
	// First-party clients skip the consent screen, also when they ask for it: `offline_access` is
	// granted only together with `prompt=consent`, so the console could get no refresh token without
	// showing the administrator a consent screen for Vrata itself. (OIDC Core §11 allows this when
	// the client is trusted.) loadExistingGrant grants what they request.
	const consent = prompts.get('consent')?.checks;
	consent?.remove('consent_prompt');
	consent?.add(
		new Check(
			'consent_prompt',
			'consent prompt was not resolved',
			'consent_required',
			(ctx) => {
				const { client, prompts: requested } = ctx.oidc;
				return client?.metadata()['first_party'] !== true &&
					requested.has('consent') &&
					ctx.oidc.promptPending('consent')
					? Check.REQUEST_PROMPT
					: Check.NO_NEED_TO_PROMPT;
			},
		),
		0,
	);
	if (policy !== undefined) prompts.add(mfaPrompt(policy), 1);
	return prompts;
}
