// SPDX-License-Identifier: Apache-2.0
// Invitations to an organization (ADR-0024). There is no secret in one: it waits for whoever signs in with the
// invited address as their verified one, so a forwarded mail gives nothing.

import { and, asc, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { realmInvitations, realmMembers, realms, users } from '../schema/index.js';
import { isAdminRole, type AdminRole } from './admins.js';
import type { Database } from './audit.js';
import type { AdminActor } from './client-admin.js';
import {
	lockMembers,
	mayManageMembers,
	memberAudit,
	withdrawInvitations,
	type MemberResult,
} from './members.js';
import { withEvents } from './outbox.js';
import type { RealmRef } from './realms.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const INVITATION_LIMITS = Object.freeze({
	ttlMs: 7 * DAY_MS,
	/** Every one is a mail to somebody who did not ask for it. */
	perRealmAndDay: 20,
});

export interface PendingInvitation {
	readonly id: string;
	readonly email: string;
	readonly role: AdminRole;
	readonly createdAt: Date;
	readonly expiresAt: Date;
}

/** As the invited person sees it. */
export interface ReceivedInvitation {
	readonly id: string;
	readonly realm: string;
	readonly displayName: string;
	readonly role: AdminRole;
	readonly invitedBy: string | null;
	readonly expiresAt: Date;
}

export type InviteResult =
	| { readonly ok: true; readonly invitation: PendingInvitation }
	| { readonly ok: false; readonly reason: 'forbidden' | 'already_member' | 'limit' };

export type AnswerResult = { readonly ok: true; readonly realm: string } | { readonly ok: false };

const columns = {
	id: realmInvitations.id,
	email: realmInvitations.email,
	role: realmInvitations.role,
	createdAt: realmInvitations.createdAt,
	expiresAt: realmInvitations.expiresAt,
};

const withRole = <Row extends { readonly role: string }>({ role, ...rest }: Row) =>
	isAdminRole(role) ? [{ ...rest, role }] : [];

const isOpen = (now: Date) =>
	and(eq(realmInvitations.status, 'open'), gt(realmInvitations.expiresAt, now));

/** Inviting an address again replaces what was open for it, with the new role and a new mail. */
export function createInvitation(
	db: Database,
	realmId: string,
	input: { readonly email: string; readonly role: AdminRole },
	actor: AdminActor,
	now: Date = new Date(),
): Promise<InviteResult> {
	return withEvents<InviteResult>(db, async (tx) => {
		await lockMembers(tx, realmId);
		const refuse = (reason: 'forbidden' | 'already_member' | 'limit') => ({
			result: { ok: false as const, reason },
			audit: memberAudit(
				realmId,
				actor,
				'member.invited',
				undefined,
				{ role: input.role, reason },
				'failure',
			),
			events: [],
		});
		if (!(await mayManageMembers(tx, realmId, actor.adminId))) return refuse('forbidden');
		const members = await tx
			.select({ id: users.id })
			.from(realmMembers)
			.innerJoin(users, eq(users.id, realmMembers.userId))
			.where(and(eq(realmMembers.realmId, realmId), eq(users.email, input.email)))
			.limit(1);
		if (members.length > 0) return refuse('already_member');
		const recent = await tx.$count(
			realmInvitations,
			and(
				eq(realmInvitations.realmId, realmId),
				gt(realmInvitations.createdAt, new Date(now.getTime() - DAY_MS)),
			),
		);
		if (recent >= INVITATION_LIMITS.perRealmAndDay) return refuse('limit');
		const replaced = await withdrawInvitations(
			tx,
			and(eq(realmInvitations.realmId, realmId), eq(realmInvitations.email, input.email)),
		);
		const [row] = await tx
			.insert(realmInvitations)
			.values({
				realmId,
				email: input.email,
				role: input.role,
				invitedBy: actor.adminId,
				createdAt: now,
				expiresAt: new Date(now.getTime() + INVITATION_LIMITS.ttlMs),
			})
			.returning(columns);
		if (row === undefined) throw new Error('invitation insert returned nothing');
		return {
			result: { ok: true, invitation: { ...row, role: input.role } },
			audit: memberAudit(
				realmId,
				actor,
				'member.invited',
				{ type: 'invitation', id: row.id },
				{ role: input.role, ...replaced },
			),
			events: [{ type: 'member.invited', payload: { invitationId: row.id } }],
		};
	});
}

/** The open ones, newest first. The daily limit and the lifetime keep the list short. */
export async function listInvitations(
	db: Database,
	realmId: string,
	now: Date = new Date(),
): Promise<readonly PendingInvitation[]> {
	const rows = await db
		.select(columns)
		.from(realmInvitations)
		.where(and(eq(realmInvitations.realmId, realmId), isOpen(now)))
		.orderBy(desc(realmInvitations.createdAt), desc(realmInvitations.id));
	return rows.flatMap(withRole);
}

export function withdrawInvitation(
	db: Database,
	realmId: string,
	invitationId: string,
	actor: AdminActor,
): Promise<MemberResult> {
	return withEvents<MemberResult>(db, async (tx) => {
		await lockMembers(tx, realmId);
		const allowed = await mayManageMembers(tx, realmId, actor.adminId);
		const { withdrawn } = await withdrawInvitations(
			tx,
			and(
				eq(realmInvitations.realmId, realmId),
				eq(realmInvitations.id, invitationId),
				allowed ? undefined : sql`false`,
			),
		);
		const reason = allowed ? 'not_found' : 'forbidden';
		return {
			result: withdrawn === undefined ? { ok: false, reason } : { ok: true },
			audit: memberAudit(
				realmId,
				actor,
				'member.invitation_withdrawn',
				{ type: 'invitation', id: invitationId },
				withdrawn === undefined ? { reason } : {},
				withdrawn === undefined ? 'failure' : 'success',
			),
			events: [],
		};
	});
}

/** The verified address of an active user of `system`: the only thing that makes an invitation theirs. */
async function verifiedAddress(db: Database, userId: string): Promise<string | undefined> {
	const [row] = await db
		.select({ email: users.email })
		.from(users)
		.innerJoin(realms, eq(realms.id, users.realmId))
		.where(
			and(
				eq(realms.slug, 'system'),
				eq(users.id, userId),
				eq(users.status, 'active'),
				isNotNull(users.emailVerifiedAt),
			),
		);
	return row?.email;
}

export async function listInvitationsFor(
	db: Database,
	userId: string,
	now: Date = new Date(),
): Promise<readonly ReceivedInvitation[]> {
	const email = await verifiedAddress(db, userId);
	if (email === undefined) return [];
	const rows = await db
		.select({
			id: realmInvitations.id,
			realm: realms.slug,
			displayName: realms.displayName,
			role: realmInvitations.role,
			invitedBy: users.email,
			expiresAt: realmInvitations.expiresAt,
		})
		.from(realmInvitations)
		.innerJoin(realms, eq(realms.id, realmInvitations.realmId))
		.leftJoin(users, eq(users.id, realmInvitations.invitedBy))
		.where(and(eq(realmInvitations.email, email), isOpen(now)))
		.orderBy(asc(realmInvitations.expiresAt))
		.limit(100);
	return rows.flatMap(withRole);
}

/**
 * Takes or declines an invitation, once. An invitation of somebody else, an old one and one that never was look
 * the same, and leave no trace in the log of an organization that the caller has nothing to do with.
 */
export async function answerInvitation(
	db: Database,
	invitationId: string,
	answer: 'accepted' | 'declined',
	actor: AdminActor,
	now: Date = new Date(),
): Promise<AnswerResult> {
	class NotTheirs extends Error {}
	try {
		return await withEvents<AnswerResult>(db, async (tx) => {
			const email = await verifiedAddress(tx, actor.adminId);
			if (email === undefined) throw new NotTheirs();
			const theirs = and(
				eq(realmInvitations.id, invitationId),
				eq(realmInvitations.email, email),
				isOpen(now),
			);
			const [found] = await tx
				.select({
					realmId: realmInvitations.realmId,
					invitedBy: realmInvitations.invitedBy,
				})
				.from(realmInvitations)
				.where(theirs);
			if (found === undefined) throw new NotTheirs();
			await lockMembers(tx, found.realmId);
			// What somebody without the right to invite has sent is worth nothing (SEC-ORG-02).
			if (
				answer === 'accepted' &&
				(found.invitedBy === null ||
					!(await mayManageMembers(tx, found.realmId, found.invitedBy)))
			)
				throw new NotTheirs();
			// Again under the lock: it may have been withdrawn or answered while this request waited.
			const [row] = await tx
				.update(realmInvitations)
				.set({ status: answer })
				.where(theirs)
				.returning({ realmId: realmInvitations.realmId, role: realmInvitations.role });
			if (row === undefined) throw new NotTheirs();
			if (answer === 'accepted') {
				// Nobody who is a member already has an open one: inviting and joining take the same lock.
				await tx
					.insert(realmMembers)
					.values({ realmId: row.realmId, userId: actor.adminId, role: row.role });
			}
			const [realm] = await tx
				.select({ slug: realms.slug })
				.from(realms)
				.where(eq(realms.id, row.realmId));
			if (realm === undefined) throw new Error('invitation without a realm');
			return {
				result: { ok: true, realm: realm.slug },
				audit: memberAudit(
					row.realmId,
					actor,
					answer === 'accepted' ? 'member.joined' : 'member.invitation_declined',
					{ type: 'invitation', id: invitationId },
					{ role: row.role },
				),
				events: [],
			};
		});
	} catch (error) {
		if (error instanceof NotTheirs) return { ok: false };
		throw error;
	}
}

/** For the idp: may this address register although registration is by invitation only? */
export async function isInvited(
	db: Database,
	email: string,
	now: Date = new Date(),
): Promise<boolean> {
	const rows = await db
		.select({ one: sql<number>`1` })
		.from(realmInvitations)
		.where(and(eq(realmInvitations.email, email), isOpen(now)))
		.limit(1);
	return rows.length > 0;
}

export interface InvitationMail {
	readonly email: string;
	readonly role: AdminRole;
	readonly invitedBy: string | null;
	readonly realm: RealmRef;
}

/** For the worker. Undefined when it is not open any more: nobody should get a mail about it. */
export async function findInvitationMail(
	db: Database,
	realmId: string,
	invitationId: string,
	now: Date = new Date(),
): Promise<InvitationMail | undefined> {
	const [row] = await db
		.select({
			email: realmInvitations.email,
			role: realmInvitations.role,
			invitedBy: users.email,
			realm: {
				id: realms.id,
				slug: realms.slug,
				displayName: realms.displayName,
				settings: realms.settings,
			},
		})
		.from(realmInvitations)
		.innerJoin(realms, eq(realms.id, realmInvitations.realmId))
		.leftJoin(users, eq(users.id, realmInvitations.invitedBy))
		.where(
			and(
				eq(realmInvitations.realmId, realmId),
				eq(realmInvitations.id, invitationId),
				isOpen(now),
			),
		);
	return row === undefined ? undefined : withRole(row)[0];
}
