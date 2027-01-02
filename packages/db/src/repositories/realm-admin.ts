// SPDX-License-Identifier: Apache-2.0
// Organizations (realms) for admin-api (B1.27, ADR-0022). A realm starts without users, clients or
// signing keys: the idp generates the keys the first time it loads the realm. The name,
// the language and registration can be changed (vrata.set_realm_profile, migration 0021), nothing else yet (B3.1).

import { realmSettings, type RealmSettings } from '@vrata/contracts/realm-settings';
import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { memberRoles, realmMembers, realms, roles } from '../schema/index.js';
import { findMemberships, type MemberAccess } from './access.js';
import type { Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { realmIdOf } from './configured-client.js';
import { withEvents } from './outbox.js';
import { mayChange } from './role-tree.js';

export interface RealmSummary {
	readonly slug: string;
	readonly displayName: string;
	readonly avatar: string | null;
	readonly createdAt: Date;
}

/** What an owner may change about it, besides the name and the picture. */
interface RealmProfile {
	readonly locale: RealmSettings['locale'];
	readonly registrationEnabled: boolean;
}

/** What is left out stays as it is at the moment of the change. */
export interface RealmChange {
	readonly displayName?: string | undefined;
	readonly locale?: RealmProfile['locale'] | undefined;
	readonly registrationEnabled?: boolean | undefined;
}

export interface RealmListItem extends RealmSummary {
	/** Null for an operator who is not a member. */
	readonly member: MemberAccess | null;
	readonly settings: RealmProfile;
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

function profileOf(stored: unknown): RealmProfile {
	const { locale, registration } = realmSettings.parse(stored);
	return { locale, registrationEnabled: registration.enabled };
}

/** Every realm, or those of one member. With what `memberId` may do in each. */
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
		.select({ id: realms.id, settings: realms.settings, ...columns })
		.from(realms)
		.leftJoin(
			realmMembers,
			and(eq(realmMembers.realmId, realms.id), eq(realmMembers.userId, query.memberId)),
		)
		.where(
			and(
				query.after === undefined ? undefined : gt(realms.slug, query.after),
				query.slug === undefined ? undefined : eq(realms.slug, query.slug),
				query.onlyTheirs ? isNotNull(realmMembers.userId) : undefined,
			),
		)
		.orderBy(asc(realms.slug))
		.limit(query.limit);
	const memberships = await findMemberships(
		db,
		query.memberId,
		rows.map(({ id }) => id),
	);
	return rows.map(({ id, settings, ...realm }) => ({
		...realm,
		member: memberships.get(id) ?? null,
		settings: profileOf(settings),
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
		const member = { realmId: id, userId: actor.adminId };
		await tx.insert(realmMembers).values({ ...member, role: 'owner' });
		// The trigger of migration 0022 has just made the first roles.
		const [owner] = await tx
			.select({ id: roles.id })
			.from(roles)
			.where(and(eq(roles.realmId, id), roles.isOwner));
		if (owner === undefined) throw new Error('a new organization without an owner role');
		await tx.insert(memberRoles).values({ ...member, roleId: owner.id });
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

/** False for `system`, whose settings belong to the installation, and for who may not do it any more. */
export function updateRealm(
	db: Database,
	realmId: string,
	slug: string,
	change: RealmChange,
	actor: AdminActor,
): Promise<boolean> {
	return withEvents(db, async (tx) => {
		const allowed = await mayChange(tx, realmId, actor.adminId, 'manage_organization');
		const [current] = await tx
			.select({ displayName: realms.displayName, settings: realms.settings })
			.from(realms)
			.where(eq(realms.id, realmId))
			// Two changes of different fields must not undo each other (avatars.ts says why not `update`).
			.for('no key update');
		if (current === undefined) throw new Error('updateRealm: no such realm');
		const before = profileOf(current.settings);
		const {
			displayName = current.displayName,
			locale = before.locale,
			registrationEnabled = before.registrationEnabled,
		} = change;
		const [row] = await tx
			.select({
				changed: sql<boolean>`vrata.set_realm_profile(${realms.id}, ${displayName}, ${locale}, ${registrationEnabled})`,
			})
			.from(realms)
			.where(and(eq(realms.id, realmId), allowed ? undefined : sql`false`));
		const changed = row?.changed === true;
		return {
			result: changed,
			audit: {
				realmId,
				actorType: 'admin',
				actorId: actor.adminId,
				action: 'realm.updated',
				targetType: 'realm',
				targetId: slug,
				outcome: changed ? 'success' : 'failure',
				details: changed ? { ...change } : {},
				...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
			},
			// The idp keeps the settings in memory.
			events: changed ? [{ type: 'realm.changed', payload: { slug } }] : [],
		};
	});
}
