// SPDX-License-Identifier: Apache-2.0
// Self-registration (B1.14). The realm must allow it; the password must pass the realm's policy
// (SEC-AUTH-02). Then the password is hashed in every case, new e-mail or taken, so both take
// the same time and get the same answer (SEC-AUTH-03); the database layer records which.

import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { hashPassword } from '@vrata/crypto';
import type { RequestContext } from '@vrata/db';
import { checkNewPassword, type PasswordBlocklist } from '@vrata/domain';
import { realmPasswordPolicy } from '@vrata/passwords';

interface RegistrationRequest extends RequestContext {
	readonly realmId: string;
	readonly settings: RealmSettings;
	/** Only addresses with an open invitation get an account; the others get the same answer (SEC-ORG-03). */
	readonly invitedOnly?: boolean;
	readonly email: string;
	readonly password: string;
}

export interface RegistrationDeps {
	readonly blocklist: PasswordBlocklist;
	isInvited(email: string): Promise<boolean>;
	/** Records that somebody without an invitation tried. */
	refused(input: RequestContext & { readonly realmId: string }): Promise<unknown>;
	register(
		input: RequestContext & {
			readonly realmId: string;
			readonly email: string;
			readonly passwordHash: string;
		},
	): Promise<unknown>;
}

type RegistrationOutcome =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: 'disabled' | 'misconfigured' }
	| {
			readonly ok: false;
			readonly reason: 'weak_password';
			readonly detail: 'too_short' | 'too_long' | 'blocklisted';
	  };

export interface Registration {
	register(request: RegistrationRequest): Promise<RegistrationOutcome>;
}

export function createRegistration(deps: RegistrationDeps): Registration {
	return {
		async register(request) {
			if (!request.settings.registration.enabled) return { ok: false, reason: 'disabled' };
			const policy = realmPasswordPolicy(request.settings);
			if (!policy.ok) return { ok: false, reason: 'misconfigured' };
			const check = checkNewPassword(request.password, policy.policy, deps.blocklist);
			if (!check.ok) return { ok: false, reason: 'weak_password', detail: check.reason };
			const passwordHash = await hashPassword(check.normalized);
			const from = {
				...(request.ip === undefined ? {} : { ip: request.ip }),
				...(request.userAgent === undefined ? {} : { userAgent: request.userAgent }),
				...(request.headlessClientId === undefined
					? {}
					: { headlessClientId: request.headlessClientId }),
			};
			const { realmId, email } = request;
			if (request.invitedOnly === true && !(await deps.isInvited(email)))
				await deps.refused({ realmId, ...from });
			else await deps.register({ realmId, email, passwordHash, ...from });
			return { ok: true };
		},
	};
}
