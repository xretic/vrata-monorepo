// SPDX-License-Identifier: Apache-2.0
// Anybody can ask for a password reset, or register with somebody else's address, without signing
// in. This cap keeps such requests from flooding a mailbox; the limits per IP and account that
// stop the requests themselves belong to the idp (B1.12).

import type { Redis } from 'ioredis';

/** Mails of one kind to one user per hour. */
export const MAIL_LIMIT = 5;
const WINDOW_SECONDS = 3_600;

export interface MailLimiter {
  /** False when the user already got enough. The same event may ask again (a retry). */
  allow(kind: string, userId: string, eventId: string): Promise<boolean>;
}

export function valkeyMailLimiter(valkey: Pick<Redis, 'multi' | 'srem'>): MailLimiter {
  return {
    async allow(kind, userId, eventId) {
      const key = `vrata:mail:${kind}:${userId}`;
      const replies = await valkey
        .multi()
        .sadd(key, eventId)
        .scard(key)
        .expire(key, WINDOW_SECONDS, 'NX')
        .exec();
      const failed = replies?.find(([error]) => error !== null)?.[0];
      if (failed) throw failed;
      const count = replies?.[1]?.[1];
      if (typeof count !== 'number') throw new Error('mail limit: unexpected answer from Valkey');
      if (count <= MAIL_LIMIT) return true;
      // Refused events must not make the set grow.
      await valkey.srem(key, eventId);
      return false;
    },
  };
}
