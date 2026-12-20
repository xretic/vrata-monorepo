// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import type { ValkeyConfig } from '@vrata/config/console';
import { Redis } from 'ioredis';
import type { KeyValue } from './session-store';

/** Fails fast when Valkey is away: no session can be checked then, so nobody gets in. */
export function connectValkey(config: ValkeyConfig): KeyValue {
  const redis = new Redis(config.url, {
    username: config.user,
    password: config.password.reveal(),
    connectTimeout: 5_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
  });
  redis.on('error', (error: Error) => {
    console.error(`valkey connection: ${error.name}`);
  });
  return withoutDetails({
    get: (key) => redis.get(key),
    set: async (key, value, ttlMs, when) => {
      const ttl = Math.ceil(ttlMs);
      const answer =
        when === 'new'
          ? await redis.set(key, value, 'PX', ttl, 'NX')
          : await redis.set(key, value, 'PX', ttl, 'XX');
      return answer === 'OK';
    },
    expire: async (key, ttlMs) => {
      await redis.pexpire(key, Math.ceil(ttlMs));
    },
    delete: async (key) => {
      await redis.del(key);
    },
  });
}

/**
 * SEC-DATA-03: ioredis puts the failed command with its arguments, so also the session ID, on
 * the error. Next.js logs whatever a route throws, so none of that leaves this file.
 */
export function withoutDetails(valkey: KeyValue): KeyValue {
  const clean = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      // Without `cause`, which would carry along what must not get out.
      throw new StoreError(error instanceof Error ? error.name : 'unknown');
    }
  };
  return {
    get: (key) => clean(valkey.get(key)),
    set: (key, value, ttlMs, when) => clean(valkey.set(key, value, ttlMs, when)),
    expire: (key, ttlMs) => clean(valkey.expire(key, ttlMs)),
    delete: (key) => clean(valkey.delete(key)),
  };
}

class StoreError extends Error {
  constructor(reason: string) {
    super(`valkey: ${reason}`);
    this.name = 'StoreError';
  }
}
