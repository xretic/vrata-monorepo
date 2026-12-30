// SPDX-License-Identifier: Apache-2.0
// Purge of expired rows (B1.18, worker role). Bounded: each table is cleared in batches of
// `batchSize`, at most `maxBatches` per run, so one run never holds long locks; the next run
// continues. Idempotent and safe to run on several workers at once (a row deleted twice is
// simply not found the second time).

import { and, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { domainEvents, emailTokens, oidcPayloads, realmInvitations } from '../schema/index.js';
import type { Database } from './audit.js';

export interface PurgeOptions {
	readonly now?: Date;
	readonly batchSize?: number;
	readonly maxBatches?: number;
	/** Dispatched domain events are kept this long for debugging and replays. */
	readonly dispatchedRetentionMs?: number;
}

export interface PurgeResult {
	readonly oidcPayloads: number;
	readonly emailTokens: number;
	readonly domainEvents: number;
	readonly invitations: number;
}

export const PURGE_DEFAULTS = Object.freeze({
	batchSize: 1_000,
	maxBatches: 50,
	dispatchedRetentionMs: 7 * 24 * 60 * 60 * 1000,
});

/** An expired invitation holds an address that nobody needs any more; a while for questions about it. */
const INVITATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

async function inBatches(
	deleteBatch: () => Promise<number>,
	batchSize: number,
	maxBatches: number,
): Promise<number> {
	let total = 0;
	for (let batch = 0; batch < maxBatches; batch += 1) {
		const deleted = await deleteBatch();
		total += deleted;
		if (deleted < batchSize) break;
	}
	return total;
}

export async function purgeExpired(db: Database, options: PurgeOptions = {}): Promise<PurgeResult> {
	const now = options.now ?? new Date();
	const batchSize = options.batchSize ?? PURGE_DEFAULTS.batchSize;
	const maxBatches = options.maxBatches ?? PURGE_DEFAULTS.maxBatches;
	const dispatchedBefore = new Date(
		now.getTime() - (options.dispatchedRetentionMs ?? PURGE_DEFAULTS.dispatchedRetentionMs),
	);

	// Sessions, grants, codes and tokens: oidc-provider never returns them after expiry anyway.
	const payloads = await inBatches(
		async () =>
			(
				await db
					.delete(oidcPayloads)
					.where(
						sql`(${oidcPayloads.realmId}, ${oidcPayloads.type}, ${oidcPayloads.id}) in (
              select ${oidcPayloads.realmId}, ${oidcPayloads.type}, ${oidcPayloads.id}
                from ${oidcPayloads}
               where ${oidcPayloads.expiresAt} < ${now}
               limit ${batchSize})`,
					)
					.returning({ id: oidcPayloads.id })
			).length,
		batchSize,
		maxBatches,
	);

	// Used or not, an expired e-mail token can never be redeemed (SEC-AUTH-06).
	const tokens = await inBatches(
		async () =>
			(
				await db
					.delete(emailTokens)
					.where(
						inArray(
							emailTokens.id,
							db
								.select({ id: emailTokens.id })
								.from(emailTokens)
								.where(lt(emailTokens.expiresAt, now))
								.limit(batchSize),
						),
					)
					.returning({ id: emailTokens.id })
			).length,
		batchSize,
		maxBatches,
	);

	// Only dispatched events: undispatched ones (also dead ones) stay for the relay or an operator.
	const events = await inBatches(
		async () =>
			(
				await db
					.delete(domainEvents)
					.where(
						inArray(
							domainEvents.id,
							db
								.select({ id: domainEvents.id })
								.from(domainEvents)
								.where(
									and(
										isNotNull(domainEvents.dispatchedAt),
										lt(domainEvents.dispatchedAt, dispatchedBefore),
									),
								)
								.limit(batchSize),
						),
					)
					.returning({ id: domainEvents.id })
			).length,
		batchSize,
		maxBatches,
	);

	const invitations = await inBatches(
		async () =>
			(
				await db
					.delete(realmInvitations)
					.where(
						inArray(
							realmInvitations.id,
							db
								.select({ id: realmInvitations.id })
								.from(realmInvitations)
								.where(
									lt(
										realmInvitations.expiresAt,
										new Date(now.getTime() - INVITATION_RETENTION_MS),
									),
								)
								.limit(batchSize),
						),
					)
					.returning({ id: realmInvitations.id })
			).length,
		batchSize,
		maxBatches,
	);

	return { oidcPayloads: payloads, emailTokens: tokens, domainEvents: events, invitations };
}
