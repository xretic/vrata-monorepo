// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import en from '../../../../messages/en.json';
import { auditActionKey, AUDIT_ACTIONS, type AuditEvent } from './actions';
import { groupByDay } from './group-by-day';

function event(id: string, occurredAt: string): AuditEvent {
	return {
		id,
		occurredAt,
		actorType: 'user',
		actorId: null,
		action: 'user.login',
		targetType: 'user',
		targetId: null,
		ip: null,
		userAgent: null,
		requestId: null,
		outcome: 'success',
		details: {},
	};
}

describe('audit events', () => {
	it('groups by UTC day whatever offset the time has', () => {
		const days = groupByDay([
			event('3', '2026-12-20T00:30:00Z'),
			event('2', '2026-12-20T00:30:00+02:00'),
			event('1', '2026-12-19T08:00:00Z'),
		]);
		expect(days.map(({ day, events }) => [day, events.map(({ id }) => id)])).toEqual([
			['2026-12-20', ['3']],
			['2026-12-19', ['2', '1']],
		]);
	});

	it('has a name for each known action and none for a new one', () => {
		expect(AUDIT_ACTIONS.map(([, key]) => key).sort()).toEqual(
			Object.keys(en.audit.actions).sort(),
		);
		expect(auditActionKey('user.teleported')).toBeUndefined();
	});

	it.each([
		'user.logout',
		'user.mfa_enrolled',
		'user.mfa_verified',
		'signing_key.revoked',
		'admin.recovered',
	])('has a name for %s, which the server writes', (action) => {
		expect(auditActionKey(action)).toBeDefined();
	});
});
