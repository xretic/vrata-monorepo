// SPDX-License-Identifier: Apache-2.0
// Tells every idp instance that a realm changed (B1.7), so that it reads the signing keys, the settings
// and the look again at once instead of after its cache time. Through the outbox: the message goes out
// only after the change is committed, and again if Valkey was away.

import { parseDomainEvent, REALM_CHANGED_CHANNEL } from '@vrata/contracts/events';
import type { EventSubscriber } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';

export interface RealmChangesDeps {
	/** Rejects while Valkey is away; the relay then repeats the event. */
	readonly publish: (channel: string, message: string) => Promise<unknown>;
	readonly logger: Pick<Logger, 'warn'>;
}

export function realmChangesSubscriber({ publish, logger }: RealmChangesDeps): EventSubscriber {
	return {
		name: 'realm-changes',
		handles: ['realm.changed'],
		async handle(event) {
			const parsed = parseDomainEvent(event.type, event.payload);
			if (!parsed.ok) throw new Error(`event ${parsed.reason}`);
			if (parsed.event.type !== 'realm.changed') return;
			try {
				await publish(REALM_CHANGED_CHANNEL, parsed.event.payload.slug);
			} catch (error) {
				// SEC-DATA-03: the name only, ioredis puts the command on the error.
				logger.warn(
					{ eventId: event.id, reason: error instanceof Error ? error.name : 'unknown' },
					'realm change not passed on, will be repeated',
				);
				throw error;
			}
		},
	};
}
