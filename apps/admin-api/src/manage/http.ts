// SPDX-License-Identifier: Apache-2.0
// Shared pieces of the v1 controllers: input parsing, realm lookup, the audit actor, and the
// mapping from storage types to response bodies (never database rows, never secrets).

import { BadRequestException, Inject, NotFoundException } from '@nestjs/common';
import { ROLE_PERMISSIONS } from '@vrata/contracts/admin';
import type {
	AdminActor,
	AuditRecord,
	ClientSummary,
	PendingInvitation,
	RealmListItem,
	RealmMember,
	ReceivedInvitation,
	RoleListItem,
	UserDetails,
	UserSummary,
} from '@vrata/db';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { AdminPrincipal } from '../auth/admin.guard.js';
import { permissionsOf, requiredPermission, SYSTEM_REALM } from '../auth/permissions.js';
import type { AdminServices } from './services.js';

export const ADMIN_SERVICES = Symbol('ADMIN_SERVICES');
export const InjectServices = () => Inject(ADMIN_SERVICES);

/** Zod at the boundary; the body says only `invalid_request` (the global filter). */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
	const result = schema.safeParse(value);
	if (!result.success) throw new BadRequestException();
	return result.data;
}

export async function realmId(
	services: AdminServices,
	slug: unknown,
	realmSlug: z.ZodType<string>,
) {
	const realm = await services.findRealm(parse(realmSlug, slug));
	if (realm === undefined) throw new NotFoundException();
	return realm.id;
}

/** For what only organizations have: the people of `system` are its users, and its roles are another table. */
export function organizationId(
	services: AdminServices,
	slug: unknown,
	realmSlug: z.ZodType<string>,
) {
	if (slug === SYSTEM_REALM) throw new NotFoundException();
	return realmId(services, slug, realmSlug);
}

export function actorOf(admin: AdminPrincipal, request: FastifyRequest): AdminActor {
	return { adminId: admin.sub, requestId: request.id };
}

/**
 * One page of a list. Reads one item more than asked for: only that tells the last page from a
 * full one, so `next` never leads to an empty page.
 */
export async function readPage<T, Body>(
	limit: number,
	fetch: (limit: number) => Promise<readonly T[]>,
	key: (item: T) => string,
	body: (item: T) => Body,
): Promise<{ readonly items: Body[]; readonly next: string | null }> {
	const found = await fetch(limit + 1);
	const items = found.slice(0, limit);
	const last = items.at(-1);
	return {
		items: items.map(body),
		next: found.length > limit && last !== undefined ? key(last) : null,
	};
}

export const avatarPath = (realm: string, name: string | null) =>
	name === null ? null : `${realm}/${name}`;

export function realmBody(realm: RealmListItem, { access }: AdminPrincipal) {
	const granted = permissionsOf({
		roles: access.roles,
		...(realm.member === null ? {} : { member: realm.member }),
	});
	return {
		slug: realm.slug,
		displayName: realm.displayName,
		avatar: avatarPath(realm.slug, realm.avatar),
		createdAt: realm.createdAt.toISOString(),
		roles: realm.member === null ? null : [...realm.member.roles],
		locale: realm.settings.locale,
		registrationEnabled: realm.settings.registrationEnabled,
		permissions: [...granted].filter((one) => granted.has(requiredPermission(one, realm.slug))),
		rolePermissions: access.roles.includes('owner')
			? [...ROLE_PERMISSIONS]
			: [...(realm.member?.permissions ?? [])],
	};
}

export const memberBody = (member: RealmMember) => ({
	userId: member.userId,
	email: member.email,
	displayName: member.displayName,
	avatar: avatarPath(SYSTEM_REALM, member.avatar),
	roles: [...member.roles],
	joinedAt: member.joinedAt.toISOString(),
});

export const invitationBody = (invitation: PendingInvitation) => ({
	id: invitation.id,
	email: invitation.email,
	role: invitation.role,
	createdAt: invitation.createdAt.toISOString(),
	expiresAt: invitation.expiresAt.toISOString(),
});

export const receivedInvitationBody = (invitation: ReceivedInvitation) => ({
	id: invitation.id,
	realm: { slug: invitation.realm, displayName: invitation.displayName },
	role: invitation.role,
	invitedBy: invitation.invitedBy,
	expiresAt: invitation.expiresAt.toISOString(),
});

export const clientBody = (realm: string) => (client: ClientSummary) => ({
	clientId: client.clientId,
	name: client.name,
	verifyEmailUri: client.verifyEmailUri,
	resetPasswordUri: client.resetPasswordUri,
	avatar: avatarPath(realm, client.avatar),
	createdAt: client.createdAt.toISOString(),
	updatedAt: client.updatedAt.toISOString(),
});

export const userBody = (realm: string) => (user: UserSummary) => ({
	id: user.id,
	email: user.email,
	emailVerified: user.emailVerified,
	displayName: user.displayName,
	avatar: avatarPath(realm, user.avatar),
	status: user.status,
	createdAt: user.createdAt.toISOString(),
	lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
});

export const userDetailsBody = (realm: string, user: UserDetails) => ({
	...userBody(realm)(user),
	hasPassword: user.hasPassword,
	mfa: user.mfa,
	roles: [...user.roles],
});

export const roleBody = (role: RoleListItem) => ({
	id: role.id,
	name: role.name,
	color: role.color,
	isOwner: role.isOwner,
	kind: role.kind,
	parentId: role.parentId,
	permissions: [...role.permissions],
	members: role.members,
	users: role.users,
	below: role.below,
	grantable: role.grantable,
});

export const auditBody = (event: AuditRecord) => ({
	id: event.id,
	occurredAt: event.occurredAt.toISOString(),
	actorType: event.actorType,
	actorId: event.actorId,
	action: event.action,
	targetType: event.targetType,
	targetId: event.targetId,
	ip: event.ip,
	userAgent: event.userAgent,
	requestId: event.requestId,
	outcome: event.outcome,
	details: event.details,
});
