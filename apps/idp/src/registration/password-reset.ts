// SPDX-License-Identifier: Apache-2.0
// Password reset (B1.15). The new password passes the realm policy (SEC-AUTH-02) before the
// token is touched, and must differ from the current one; the database layer redeems the token,
// stores the hash and revokes every session and token of the user (SEC-AUTH-07).

import { setTimeout as sleep } from 'node:timers/promises';

import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { hashPassword, verifyPassword } from '@vrata/crypto';
import type { NewPassword, RequestContext, ResetResult } from '@vrata/db';
import { checkNewPassword, type PasswordBlocklist } from '@vrata/domain';
import { realmPasswordPolicy } from '@vrata/passwords';

export interface PasswordResetDeps {
	readonly blocklist: PasswordBlocklist;
	/** Waits; replaced in tests. */
	readonly pause?: (ms: number) => Promise<unknown>;
	request(realmId: string, email: string, request?: RequestContext): Promise<void>;
	complete(
		realmId: string,
		token: string,
		choose: (currentHash: string | undefined) => Promise<NewPassword>,
		request?: RequestContext,
	): Promise<ResetResult>;
}

type WeakReason = 'too_short' | 'too_long' | 'blocklisted' | 'same_as_previous';

type CompleteOutcome =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: 'invalid_token' | 'misconfigured' }
	| { readonly ok: false; readonly reason: 'weak_password'; readonly detail: WeakReason };

export interface PasswordReset {
	request(realmId: string, email: string, request?: RequestContext): Promise<void>;
	complete(input: {
		readonly realmId: string;
		readonly settings: RealmSettings;
		readonly token: string;
		readonly password: string;
		readonly request?: RequestContext;
	}): Promise<CompleteOutcome>;
}

/**
 * How long a reset request takes, whatever happens. A known address costs one more row and a
 * transaction, and no argon2 work hides that difference (SEC-AUTH-03). Well above both.
 */
const REQUEST_MS = 300;

export function createPasswordReset(deps: PasswordResetDeps): PasswordReset {
	return {
		async request(realmId, email, request) {
			await Promise.all([
				request === undefined
					? deps.request(realmId, email)
					: deps.request(realmId, email, request),
				(deps.pause ?? sleep)(REQUEST_MS),
			]);
		},
		async complete({ realmId, settings, token, password, request }) {
			const policy = realmPasswordPolicy(settings);
			if (!policy.ok) return { ok: false, reason: 'misconfigured' };
			const check = checkNewPassword(password, policy.policy, deps.blocklist);
			if (!check.ok) return { ok: false, reason: 'weak_password', detail: check.reason };
			const choose = async (currentHash: string | undefined): Promise<NewPassword> => {
				if (
					currentHash !== undefined &&
					(await verifyPassword(currentHash, check.normalized))
				) {
					return { ok: false, reason: 'same_as_previous' };
				}
				return { ok: true, hash: await hashPassword(check.normalized) };
			};
			const result = await deps.complete(realmId, token, choose, request);
			if (result.ok) return { ok: true };
			return result.reason === 'same_as_previous'
				? { ok: false, reason: 'weak_password', detail: 'same_as_previous' }
				: { ok: false, reason: 'invalid_token' };
		},
	};
}
