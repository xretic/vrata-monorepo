// SPDX-License-Identifier: Apache-2.0
import type { RolePermission } from '@vrata/contracts/admin';
import type { AdminAccess } from '@vrata/db';
import { describe, expect, it } from 'vitest';
import type { AdminPrincipal } from '../auth/admin.guard.js';
import { realmBody } from './http.js';

function permissions(
	slug: string,
	access: Omit<AdminAccess, 'emailVerified'>,
	member: readonly RolePermission[] | null = null,
) {
	const realm = {
		slug,
		displayName: slug,
		avatar: null,
		createdAt: new Date(0),
		member: member === null ? null : { permissions: member, roles: [] },
		settings: { locale: 'en' as const, registrationEnabled: true },
	};
	const admin = { access: { ...access, emailVerified: true } } as AdminPrincipal;
	return realmBody(realm, admin).permissions;
}

describe('realmBody', () => {
	it('SEC-ORG-01: says what the caller may do in this realm, by the rule of the guard', () => {
		expect(permissions('acme', { roles: [] }, [])).toEqual(['read']);
		expect(permissions('acme', { roles: [] })).toEqual([]);
		expect(permissions('acme', { roles: ['viewer'] }, ['manage_roles'])).toEqual([
			'read',
			'view_users',
			'view_audit',
			'manage_roles',
		]);
		// Changing the realm of the administrators is for an owner among them.
		expect(permissions('system', { roles: ['admin'] })).toEqual([
			'read',
			'view_users',
			'view_audit',
		]);
		expect(permissions('system', { roles: ['owner'] })).toContain('manage_admins');
	});
});
