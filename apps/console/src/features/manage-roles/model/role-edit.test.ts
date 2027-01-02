// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { NO_EDIT, requestOf, togglePermission, withEdit } from './role-edit';

const role = { name: 'Support', color: null, permissions: ['view_users', 'manage_users'] };

describe('the edit of a role', () => {
	it('sends nothing but what was changed', () => {
		expect(requestOf(NO_EDIT)).toEqual({});
		const edit = togglePermission(role, { ...NO_EDIT, name: 'Help' }, 'view_audit');
		expect(requestOf(edit)).toEqual({ name: 'Help', grant: ['view_audit'] });
		expect(requestOf(togglePermission(role, NO_EDIT, 'view_users'))).toEqual({
			revoke: ['view_users'],
		});
	});

	it('forgets a permission that is switched back', () => {
		for (const permission of ['view_users', 'view_audit'] as const) {
			const once = togglePermission(role, NO_EDIT, permission);
			expect(togglePermission(role, once, permission)).toEqual(NO_EDIT);
		}
	});

	it('SEC-ORG-04: does not bring back a permission that somebody else took away meanwhile', () => {
		const edit = togglePermission(role, NO_EDIT, 'view_audit');
		const now = { ...role, permissions: ['view_users'] };
		expect(withEdit(now, edit).permissions).toEqual(['view_users', 'view_audit']);
		expect(requestOf(edit)).toEqual({ grant: ['view_audit'] });
	});
});
