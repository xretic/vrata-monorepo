// SPDX-License-Identifier: Apache-2.0
// Organizations (realms) for admin-api (B1.27, ADR-0022). A realm starts without users, clients or
// signing keys: the idp generates the keys the first time it loads the realm. It stays as
// created until realm settings can be edited (B3.1): vrata_admin may not update `realms`.

import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { realmMembers, realms } from '../schema/index.js';
import { isAdminRole, type AdminRole } from './admins.js';
import type { Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { realmIdOf } from './configured-client.js';
import { withEvents } from './outbox.js';

export interface RealmSummary {
	readonly slug: string;
	readonly displayName: string;
	readonly avatar: string | null;
	readonly createdAt: Date;
}

export interface RealmListItem extends RealmSummary {
	/** Null for an operator who is not a member. */
	readonly role: AdminRole | null;
}

export interface NewRealm {
	readonly slug: string;
	readonly displayName: string;
	readonly locale: RealmSettings['locale'];
	/** Whether anybody may register. Nothing else creates users yet, so a closed realm stays empty. */
	readonly registrationEnabled: boolean;
	/** SEC-SESS-05; 14 days when absent. */
	readonly session?: RealmSettings['session'];
}

export type CreateRealmResult =
	| { readonly ok: true; readonly realm: RealmSummary }
	| { readonly ok: false; readonly reason: 'slug_taken' | 'too_many' };

const columns = {
	slug: realms.slug,
	displayName: realms.displayName,
	avatar: realms.avatar,
	createdAt: realms.createdAt,
};

/** Every realm, or those of one member. With the role that `memberId` has in each. */
export async function listRealms(
	db: Database,
	query: {
		readonly limit: number;
		readonly after?: string | undefined;
		readonly memberId: string;
		readonly onlyTheirs: boolean;
		/** Only this one. */
		readonly slug?: string | undefined;
	},
): Promise<readonly RealmListItem[]> {
	const rows = await db
		.select({ ...columns, role: realmMembers.role })
		.from(realms)
		.leftJoin(
			realmMembers,
			and(eq(realmMembers.realmId, realms.id), eq(realmMembers.userId, query.memberId)),
		)
		.where(
			and(
				query.after === undefined ? undefined : gt(realms.slug, query.after),
				query.slug === undefined ? undefined : eq(realms.slug, query.slug),
				query.onlyTheirs ? isNotNull(realmMembers.role) : undefined,
			),
		)
		.orderBy(asc(realms.slug))
		.limit(query.limit);
	return rows.map(({ role, ...realm }) => ({
		...realm,
		role: isAdminRole(role) ? role : null,
	}));
}

/**
 * Creates the realm with its creator as the owner (ADR-0024). Refusals are audited in `system`: whoever
 * tries names of organizations must not write into the log of somebody else's.
 */
export function createRealm(
	db: Database,
	input: NewRealm,
	actor: AdminActor,
	/**
	 * For somebody who is not an operator: most organizations that they may ever create, since names stay taken.
	 * The realm remembers them, and has limits of its own (`selfService` of `findMailRecipient`).
	 */
	maxCreated?: number,
): Promise<CreateRealmResult> {
	const settings: Pick<RealmSettings, 'locale' | 'registration' | 'session'> = {
		locale: input.locale,
		registration: { enabled: input.registrationEnabled },
		...(input.session === undefined ? {} : { session: input.session }),
	};
	const audit = (
		realmId: string,
		outcome: 'success' | 'failure',
		details: Record<string, unknown>,
	) => ({
		realmId,
		actorType: 'admin' as const,
		actorId: actor.adminId,
		action: 'realm.created',
		targetType: 'realm',
		targetId: input.slug,
		outcome,
		details,
		...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
	});
	return withEvents<CreateRealmResult>(db, async (tx) => {
		const refuse = async (reason: 'slug_taken' | 'too_many') => ({
			result: { ok: false as const, reason },
			audit: audit(await realmIdOf(tx, 'system'), 'failure', { reason }),
			events: [],
		});
		if (maxCreated !== undefined) {
			// Two requests at once would both count the same number.
			const lock = `vrata.realm_creator:${actor.adminId}`;
			await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
			const created = await tx.$count(realms, eq(realms.createdBy, actor.adminId));
			if (created >= maxCreated) return refuse('too_many');
		}
		const [row] = await tx
			.insert(realms)
			.values({
				slug: input.slug,
				displayName: input.displayName,
				settings,
				createdBy: maxCreated === undefined ? null : actor.adminId,
			})
			.onConflictDoNothing({ target: realms.slug })
			.returning({ id: realms.id, ...columns });
		if (row === undefined) return refuse('slug_taken');
		const { id, ...realm } = row;
		await tx.insert(realmMembers).values({ realmId: id, userId: actor.adminId, role: 'owner' });
		return {
			result: { ok: true, realm },
			audit: audit(id, 'success', {
				registrationEnabled: input.registrationEnabled,
				...(input.session === undefined ? {} : { session: input.session }),
			}),
			events: [],
		};
	});
}
