// SPDX-License-Identifier: Apache-2.0
// Hears from the worker that a realm changed (B1.7, apps/worker/src/realm-changes.ts). Only a hint to
// read the realm again: nothing in the message is used but which realm. While Valkey is away the cache
// time of the registry applies.

import type { ValkeyConfig } from '@vrata/config';
import { REALM_CHANGED_CHANNEL } from '@vrata/contracts/events';
import type { Logger } from '@vrata/logger';
import { Redis } from 'ioredis';
import type { InvalidationSource } from './registry.js';

/** The part of ioredis that is used here. */
export interface SubscriberConnection {
	on(event: 'ready', listener: () => void): unknown;
	on(event: 'error', listener: (error: Error) => void): unknown;
	on(event: 'message', listener: (channel: string, message: string) => void): unknown;
	subscribe(channel: string): Promise<unknown>;
	disconnect(): void;
}

export interface Invalidations extends InvalidationSource {
	close(): void;
}

/** A connection of its own: one that subscribes can do nothing else. */
export function connectInvalidations(config: ValkeyConfig, logger: Logger): Invalidations {
	return listenForChanges(
		new Redis(config.url, {
			username: config.user,
			password: config.password.reveal(),
			connectTimeout: 5_000,
			// Done below, because what was missed in between matters too.
			autoResubscribe: false,
		}),
		logger,
	);
}

export function listenForChanges(connection: SubscriberConnection, logger: Logger): Invalidations {
	const listeners = new Set<(realm: string | undefined) => void>();
	const tell = (realm: string | undefined) => {
		for (const listener of listeners) listener(realm);
	};
	// SEC-DATA-03: the name only, see security/valkey.ts.
	const warn = (error: unknown) => {
		logger.warn(
			{ reason: error instanceof Error ? error.name : 'unknown' },
			'valkey subscription error: realm changes apply after the cache time',
		);
	};
	connection.on('error', warn);
	// Also after every reconnect: messages sent in between are lost, so all realms are read again.
	connection.on('ready', () => {
		connection.subscribe(REALM_CHANGED_CHANNEL).then(() => {
			tell(undefined);
		}, warn);
	});
	connection.on('message', (channel, realm) => {
		if (channel === REALM_CHANGED_CHANNEL) tell(realm);
	});
	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		close() {
			connection.disconnect();
		},
	};
}
