// SPDX-License-Identifier: Apache-2.0
// Counters in Valkey for attempt-limits.ts, with counters in memory to fall back on.

import type { ValkeyConfig } from '@vrata/config';
import type { Logger } from '@vrata/logger';
import { Redis } from 'ioredis';
import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible';
import type { CounterFactory } from './attempt-limits.js';

export interface ValkeyCounters {
	readonly counter: CounterFactory;
	close(): void;
}

export function connectCounters(config: ValkeyConfig, logger: Logger): ValkeyCounters {
	// A sign-in must not wait for Valkey: no queue while it is away, and a short limit per command.
	const connection = new Redis(config.url, {
		username: config.user,
		password: config.password.reveal(),
		connectTimeout: 5_000,
		commandTimeout: 250,
		maxRetriesPerRequest: 1,
		enableOfflineQueue: false,
	});
	// SEC-DATA-03: the name only. ioredis puts the command and its arguments on the error, and the
	// first command carries the password.
	connection.on('error', (error: Error) => {
		logger.warn(
			{ reason: error.name },
			'valkey connection error: rate limits count per instance',
		);
	});
	return {
		counter: (options) =>
			new RateLimiterRedis({
				...options,
				storeClient: connection,
				rejectIfRedisNotReady: true,
				insuranceLimiter: new RateLimiterMemory(options),
			}),
		close() {
			connection.disconnect();
		},
	};
}
