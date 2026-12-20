// SPDX-License-Identifier: Apache-2.0
// Administrator sessions in Valkey (ADR-0009): the browser has a random ID and nothing else.
import 'server-only';

import { z } from 'zod';
import type { Seal } from './seal';

/** SEC-SESS-05: 30 minutes without a request, and 12 hours in any case. */
export const IDLE_SECONDS = 30 * 60;
export const ABSOLUTE_SECONDS = 12 * 60 * 60;
/** Longer than a refresh with every step at its timeout: discovery, refresh and Valkey. */
const LOCK_MS = 30_000;
/** Near its end a lock is left to expire: the next holder may have it already. */
const UNLOCK_MARGIN_MS = 5_000;

const session = z.object({
  subject: z.string(),
  accessToken: z.string(),
  /** Seconds since 1970. */
  accessTokenExpiresAt: z.number(),
  refreshToken: z.string().optional(),
  createdAt: z.number(),
});
export type Session = z.infer<typeof session>;

/** The few Valkey commands used here. */
export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number, when: 'new' | 'exists'): Promise<boolean>;
  expire(key: string, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

/** The right to refresh one session, until `expiresAt` (milliseconds since 1970). */
export interface Lease {
  readonly expiresAt: number;
}

export interface SessionStore {
  create(id: string, session: Session): Promise<void>;
  /** Also counts as activity. */
  read(id: string): Promise<Session | undefined>;
  /** False, and nothing written, if the session was signed out in the meantime. */
  update(id: string, session: Session): Promise<boolean>;
  delete(id: string): Promise<void>;
  /** For one caller at a time, across all console instances. */
  lock(id: string): Promise<Lease | undefined>;
  unlock(id: string, lease: Lease): Promise<void>;
}

const ID = /^[A-Za-z0-9_-]{43}$/;
export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

export function createSessionStore(
  valkey: KeyValue,
  seal: Seal,
  now: () => number = Date.now,
): SessionStore {
  const key = (id: string) => `vrata:console:session:${id}`;
  const lockKey = (id: string) => `vrata:console:refresh:${id}`;
  const endOf = (value: Session) => (value.createdAt + ABSOLUTE_SECONDS) * 1_000;
  const ttl = (value: Session) => Math.min(IDLE_SECONDS * 1_000, endOf(value) - now());
  const write = async (id: string, value: Session, when: 'new' | 'exists') => {
    const ttlMs = ttl(value);
    if (ttlMs <= 0) return false;
    // The ID is bound in, so a value copied to another key in Valkey does not open there.
    const sealed = await seal.seal(`session:${id}`, value, new Date(endOf(value)));
    return valkey.set(key(id), sealed, ttlMs, when);
  };
  return {
    create: async (id, value) => {
      if (!(await write(id, value, 'new'))) throw new Error('the session was not stored');
    },
    update: (id, value) => write(id, value, 'exists'),
    read: async (id) => {
      const sealed = await valkey.get(key(id));
      if (sealed === null) return undefined;
      const value = await seal.open(`session:${id}`, sealed, session);
      if (value === undefined || ttl(value) <= 0) return undefined;
      await valkey.expire(key(id), ttl(value));
      return value;
    },
    delete: (id) => valkey.delete(key(id)),
    lock: async (id) => {
      const expiresAt = now() + LOCK_MS;
      return (await valkey.set(lockKey(id), '1', LOCK_MS, 'new')) ? { expiresAt } : undefined;
    },
    unlock: async (id, lease) => {
      if (now() < lease.expiresAt - UNLOCK_MARGIN_MS) await valkey.delete(lockKey(id));
    },
  };
}
