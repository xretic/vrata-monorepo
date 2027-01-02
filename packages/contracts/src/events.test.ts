// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { EVENT_CATALOG, EVENT_TYPES, isEventType, parseDomainEvent } from './events.js';

const userId = '01a27a9f-fc70-7fff-be48-7a3b55b32e82';

describe('domain event catalog', () => {
	it('names every event <entity>.<past-tense verb> with a positive integer version', () => {
		for (const type of EVENT_TYPES) {
			expect(type).toMatch(/^[a-z]+\.[a-z_]+ed$/);
			expect(Number.isInteger(EVENT_CATALOG[type].version)).toBe(true);
			expect(EVENT_CATALOG[type].version).toBeGreaterThan(0);
		}
	});

	it('contains the v1 events of ADR-0017 and later tasks', () => {
		expect([...EVENT_TYPES].sort()).toEqual([
			'member.invited',
			'realm.changed',
			'session.revoked',
			'user.created',
			'user.email_verified',
			'user.mfa_enrolled',
			'user.password_assigned',
			'user.password_changed',
			'user.password_reset_requested',
			'user.registration_attempted',
			'user.verification_requested',
		]);
	});

	it.each(EVENT_TYPES)('SEC-DATA-03: %s refuses any extra field, such as a raw token', (type) => {
		const valid =
			type === 'realm.changed'
				? { slug: 'acme' }
				: type === 'session.revoked'
					? { userId, reason: 'logout' }
					: type === 'member.invited'
						? { invitationId: userId }
						: { userId };
		expect(parseDomainEvent(type, valid)).toEqual({
			ok: true,
			event: { type, payload: valid },
			version: 1,
		});
		for (const extra of ['token', 'password', 'secret', 'email']) {
			expect(parseDomainEvent(type, { ...valid, [extra]: 'x' })).toEqual({
				ok: false,
				reason: 'invalid_payload',
			});
		}
	});

	it('SEC-API-06: a mail with a link names the site, never an address for the link', () => {
		for (const type of ['user.verification_requested', 'user.password_reset_requested']) {
			expect(parseDomainEvent(type, { userId, clientId: 'shop' }).ok).toBe(true);
			for (const extra of ['url', 'uri', 'verifyEmailUri', 'resetPasswordUri'])
				expect(parseDomainEvent(type, { userId, [extra]: 'https://x.test' }).ok).toBe(
					false,
				);
		}
		expect(parseDomainEvent('user.password_changed', { userId, clientId: 'shop' }).ok).toBe(
			false,
		);
	});

	it('refuses unknown types and malformed payloads', () => {
		expect(parseDomainEvent('user.deleted', { userId })).toEqual({
			ok: false,
			reason: 'unknown_type',
		});
		expect(parseDomainEvent('toString', { userId })).toEqual({
			ok: false,
			reason: 'unknown_type',
		});
		expect(parseDomainEvent('user.created', { userId: 'not-a-uuid' })).toEqual({
			ok: false,
			reason: 'invalid_payload',
		});
		expect(parseDomainEvent('session.revoked', { userId, reason: 'other' }).ok).toBe(false);
		expect(isEventType('user.created')).toBe(true);
	});
});
