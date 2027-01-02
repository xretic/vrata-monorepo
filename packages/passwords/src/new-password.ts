// SPDX-License-Identifier: Apache-2.0
// A password that somebody else chooses for a user (B3.3): the same rules as when they choose it themselves.

import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { hashPassword } from '@vrata/crypto';
import { checkNewPassword, type PasswordBlocklist } from '@vrata/domain';
import { realmPasswordPolicy } from './policy.js';
import { BUSY, type WorkLimiter } from './work-limiter.js';

export type NewPasswordHash =
	| { readonly ok: true; readonly hash: string }
	| { readonly ok: false; readonly reason: 'weak' | 'busy' };

export type PasswordSetter = (raw: string, settings: RealmSettings) => Promise<NewPasswordHash>;

export function createPasswordSetter(deps: {
	readonly blocklist: PasswordBlocklist;
	readonly work: WorkLimiter;
}): PasswordSetter {
	return async (raw, settings) => {
		const policy = realmPasswordPolicy(settings);
		// Settings that cannot be right let no password through.
		if (!policy.ok) return { ok: false, reason: 'weak' };
		const check = checkNewPassword(raw, policy.policy, deps.blocklist);
		if (!check.ok) return { ok: false, reason: 'weak' };
		const hash = await deps.work.run(() => hashPassword(check.normalized));
		return hash === BUSY ? { ok: false, reason: 'busy' } : { ok: true, hash };
	};
}
