// SPDX-License-Identifier: Apache-2.0
// Realm lookup (ADR-0010). The idp resolves the realm of every request from the path slug.

import { eq } from 'drizzle-orm';
import { realms } from '../schema/index.js';
import type { Database } from './audit.js';

export interface RealmRef {
	readonly id: string;
	readonly slug: string;
	readonly displayName: string;
	/** Raw `settings` JSON; parse with `realmSettings` from @vrata/contracts. */
	readonly settings: unknown;
}

export async function findRealmBySlug(db: Database, slug: string): Promise<RealmRef | undefined> {
	const [row] = await db
		.select({
			id: realms.id,
			slug: realms.slug,
			displayName: realms.displayName,
			settings: realms.settings,
		})
		.from(realms)
		.where(eq(realms.slug, slug))
		.limit(1);
	return row;
}

/** As stored; whoever reads them validates them. */
export async function findRealmSettings(db: Database, realmId: string): Promise<unknown> {
	const [realm] = await db
		.select({ settings: realms.settings })
		.from(realms)
		.where(eq(realms.id, realmId));
	return realm?.settings;
}
