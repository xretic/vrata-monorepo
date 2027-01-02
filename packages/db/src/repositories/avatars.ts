// SPDX-License-Identifier: Apache-2.0
// Which picture a person, an organization or an application has (ADR-0025). The file itself is in the object
// storage: the caller puts it there first and deletes the one that this returns, so a name here always has a file.

import { and, eq } from 'drizzle-orm';
import { oidcClients, realms, users } from '../schema/index.js';
import type { Database } from './audit.js';
import { isSystem, type AdminActor } from './client-admin.js';
import { withEvents } from './outbox.js';
import { lockUsers, mayChange } from './role-tree.js';

export type AvatarOwner =
	| { readonly type: 'realm' }
	| { readonly type: 'user'; readonly id: string }
	| { readonly type: 'client'; readonly id: string };

export type AvatarResult =
	/** `replaced`: the file that nothing points to any more. */
	| { readonly ok: true; readonly replaced: string | null }
	| { readonly ok: false; readonly reason: 'not_found' | 'system_realm' | 'forbidden' };

const NEEDED = {
	realm: 'manage_organization',
	client: 'manage_applications',
	user: 'manage_users',
} as const;

function tableOf(owner: AvatarOwner, realmId: string) {
	switch (owner.type) {
		case 'realm':
			return { table: realms, row: eq(realms.id, realmId) };
		case 'user':
			return { table: users, row: and(eq(users.realmId, realmId), eq(users.id, owner.id)) };
		case 'client':
			return {
				table: oidcClients,
				row: and(eq(oidcClients.realmId, realmId), eq(oidcClients.id, owner.id)),
			};
	}
}

/** `avatar`: the name of the stored file, or null to have none. */
export function setAvatar(
	db: Database,
	realmId: string,
	owner: AvatarOwner,
	avatar: string | null,
	actor: AdminActor,
): Promise<AvatarResult> {
	const { table, row } = tableOf(owner, realmId);
	return withEvents<AvatarResult>(db, async (tx) => {
		const [realm] = await tx
			.select({ slug: realms.slug })
			.from(realms)
			.where(eq(realms.id, realmId));
		const audit = (outcome: 'success' | 'failure', details: Record<string, unknown>) => ({
			realmId,
			actorType: 'admin' as const,
			actorId: actor.adminId,
			action: `${owner.type}.avatar_changed`,
			targetType: owner.type,
			// An organization is known by its short name, as in `realm.created` and `realm.updated`.
			targetId: owner.type === 'realm' ? (realm?.slug ?? realmId) : owner.id,
			outcome,
			details,
			...(actor.requestId === undefined ? {} : { requestId: actor.requestId }),
		});
		const refuse = (reason: 'not_found' | 'system_realm' | 'forbidden') => ({
			result: { ok: false as const, reason },
			audit: audit('failure', { reason }),
			events: [],
		});
		// SEC-API-02: the console's client belongs to the configuration of the installation.
		if (owner.type === 'client' && (await isSystem(tx, realmId))) return refuse('system_realm');
		if (owner.type === 'user') await lockUsers(tx, actor.adminId, owner.id);
		const [current] = await tx
			.select({ avatar: table.avatar })
			.from(table)
			.where(row)
			// Not `update`: every audit event refers to its realm, so a sign-in that holds the chain of the audit
			// log would wait for this row while this waits for the chain.
			.for('no key update');
		if (current === undefined) return refuse('not_found');
		// SEC-ORG-04, except for the own picture.
		const isOwn = owner.type === 'user' && owner.id === actor.adminId;
		const user = owner.type === 'user' ? owner.id : undefined;
		if (!isOwn && !(await mayChange(tx, realmId, actor.adminId, NEEDED[owner.type], user)))
			return refuse('forbidden');
		await tx.update(table).set({ avatar }).where(row);
		return {
			result: { ok: true, replaced: current.avatar },
			audit: audit('success', { removed: avatar === null }),
			events: [],
		};
	});
}

/** For the idp: whether a user of this realm has this picture. Asked before the storage, which costs more. */
export async function isUserAvatar(db: Database, realmId: string, name: string): Promise<boolean> {
	const rows = await db
		.select({ id: users.id })
		.from(users)
		.where(and(eq(users.realmId, realmId), eq(users.avatar, name)))
		.limit(1);
	return rows.length > 0;
}
