// SPDX-License-Identifier: Apache-2.0
// Anybody can ask for a password reset, or register with somebody else's address, without signing
// in. This cap keeps such requests from flooding a mailbox; the limits per IP and account that
// stop the requests themselves belong to the idp (apps/idp/src/security/attempt-limits.ts).

import type { Redis } from 'ioredis';

interface Limit {
	readonly count: number;
	readonly seconds: number;
}

/** Mails of one kind to one user per hour. */
export const MAIL_LIMIT = 5;
const PER_USER: Limit = { count: MAIL_LIMIT, seconds: 3_600 };
/**
 * Per hour to one address that has not been confirmed, from all organizations that people made for themselves
 * (ADR-0024): a stranger can own several.
 */
export const PER_ADDRESS: Limit = { count: 10, seconds: 3_600 };
/**
 * From one organization that somebody made for themselves, per day. Nobody has vouched for it, and its
 * registration form can write to any address.
 */
export const PER_SELF_SERVICE_REALM: Limit = { count: 500, seconds: 86_400 };

export interface MailLimiter {
	/** False when `key` already got enough. The same event may ask again (a retry). */
	allow(kind: string, key: string, eventId: string, limit?: Limit): Promise<boolean>;
}

export function valkeyMailLimiter(valkey: Pick<Redis, 'multi' | 'srem'>): MailLimiter {
	return {
		async allow(kind, whose, eventId, limit = PER_USER) {
			const key = `vrata:mail:${kind}:${whose}`;
			const replies = await valkey
				.multi()
				.sadd(key, eventId)
				.scard(key)
				.expire(key, limit.seconds, 'NX')
				.exec();
			const failed = replies?.find(([error]) => error !== null)?.[0];
			if (failed) throw failed;
			const count = replies?.[1]?.[1];
			if (typeof count !== 'number')
				throw new Error('mail limit: unexpected answer from Valkey');
			if (count <= limit.count) return true;
			// Refused events must not make the set grow.
			await valkey.srem(key, eventId);
			return false;
		},
	};
}
