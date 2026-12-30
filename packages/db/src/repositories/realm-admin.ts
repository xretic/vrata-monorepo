// SPDX-License-Identifier: Apache-2.0
// Organizations (realms) for admin-api (B1.27, ADR-0022). A realm starts without users, clients or
// signing keys: the idp generates the keys the first time it loads the realm. Of `realms` vrata_admin may
// change the branding only; the rest stays as created until realm settings can be edited (B3.1).

import { realmBranding, type RealmBrandingRequest } from '@vrata/contracts/branding';
import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { asc, eq, gt, sql } from 'drizzle-orm';
import { realms } from '../schema/index.js';
import type { Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import { withEvents } from './outbox.js';

export interface RealmSummary {
	readonly slug: string;
	readonly displayName: string;
	readonly createdAt: Date;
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
	| { readonly ok: false; readonly reason: 'slug_taken' };

const columns = {
	slug: realms.slug,
	displayName: realms.displayName,
	createdAt: realms.createdAt,
};

export async function listRealms(
	db: Database,
	page: { readonly limit: number; readonly after?: string | undefined },
): Promise<readonly RealmSummary[]> {
	return db
		.select(columns)
		.from(realms)
		.where(page.after === undefined ? undefined : gt(realms.slug, page.after))
		.orderBy(asc(realms.slug))
		.limit(page.limit);
}

/** Audited in the new realm, or in the existing one when the slug is taken. */
export function createRealm(
	db: Database,
	input: NewRealm,
	actor: AdminActor,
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
		const [row] = await tx
			.insert(realms)
			.values({ slug: input.slug, displayName: input.displayName, settings })
			.onConflictDoNothing({ target: realms.slug })
			.returning({ id: realms.id, ...columns });
		if (row !== undefined) {
			const { id, ...realm } = row;
			return {
				result: { ok: true, realm },
				audit: audit(id, 'success', {
					registrationEnabled: input.registrationEnabled,
					...(input.session === undefined ? {} : { session: input.session }),
				}),
				events: [],
			};
		}
		const [existing] = await tx
			.select({ id: realms.id })
			.from(realms)
			.where(eq(realms.slug, input.slug));
		if (existing === undefined) throw new Error('realm: conflict without an existing realm');
		return {
			result: { ok: false, reason: 'slug_taken' },
			audit: audit(existing.id, 'failure', { reason: 'slug_taken' }),
			events: [],
		};
	});
}

/** Logo and colour of the sign-in pages (F1.2). What does not match the contract counts as not set. */
export async function getRealmBranding(
	db: Database,
	realmId: string,
): Promise<RealmBrandingRequest | undefined> {
	const [row] = await db
		.select({ branding: realms.branding })
		.from(realms)
		.where(eq(realms.id, realmId));
	if (row === undefined) return undefined;
	const stored = realmBranding.safeParse(row.branding);
	return { logo: stored.data?.logo ?? null, primaryColor: stored.data?.primaryColor ?? null };
}

/** SEC-WEB-04: the caller has checked the values. The audit log gets the colour, not the picture. */
export function setRealmBranding(
	db: Database,
	realmId: string,
	{ logo, primaryColor }: RealmBrandingRequest,
	actor: AdminActor,
): Promise<RealmBrandingRequest> {
	return withEvents(db, async (tx) => {
		const [row] = await tx
			.update(realms)
			.set({
				branding: {
					...(logo === null ? {} : { logo }),
					...(primaryColor === null ? {} : { primaryColor }),
				},
				updatedAt: sql`now()`,
			})
			.where(eq(realms.id, realmId))
			.returning({ slug: realms.slug });
		if (row === undefined) throw new Error('realm: branding of an unknown realm');
		return {
			result: { logo, primaryColor },
			audit: {
				realmId,
				actorType: 'admin',
				actorId: actor.adminId,
				action: 'realm.branding_changed',
				targetType: 'realm',
				targetId: row.slug,
				outcome: 'success',
				details: { logo: logo !== null, primaryColor },
				...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
			},
			events: [{ type: 'realm.changed', payload: { slug: row.slug } }],
		};
	});
}
