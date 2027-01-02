// SPDX-License-Identifier: Apache-2.0
import type { RolePermission } from '@vrata/contracts/admin';
import type { AdminAccess } from '@vrata/db';
import { describe, expect, it } from 'vitest';
import type { AdminPrincipal } from '../auth/admin.guard.js';
import { realmBody } from './http.js';

function bodyFor(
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
	return realmBody(realm, admin);
}
const permissions = (...of: Parameters<typeof bodyFor>) => bodyFor(...of).permissions;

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

	it('SEC-ORG-04: what an operator may do is not theirs to put into a role', () => {
		const passes = (...of: Parameters<typeof bodyFor>) => bodyFor(...of).rolePermissions;
		expect(passes('acme', { roles: ['admin'] }, ['manage_roles'])).toEqual(['manage_roles']);
		expect(passes('acme', { roles: ['admin'] })).toEqual([]);
		expect(passes('acme', { roles: ['owner'] })).toContain('manage_credentials');
	});
});
