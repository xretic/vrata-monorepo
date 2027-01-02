// SPDX-License-Identifier: Apache-2.0
import { clientUpdateRequest, type ClientResponse } from '@vrata/contracts/admin';
import { describe, expect, it } from 'vitest';
import { canSave, createDraftStore, isDirty } from './draft-store';

const client: ClientResponse = {
	clientId: 'partner-reports',
	name: 'Partner reports',
	verifyEmailUri: 'https://reports.example.com/verify',
	resetPasswordUri: 'https://reports.example.com/reset',
	avatar: null,
	createdAt: '2026-12-01T00:00:00Z',
	updatedAt: '2026-12-01T00:00:00Z',
};

describe('application draft', () => {
	it('is dirty only while it differs from what is saved', () => {
		const store = createDraftStore(client);
		expect(isDirty(store.getState())).toBe(false);
		for (const change of [
			{ name: 'Reports' },
			{ verifyEmailUri: 'https://reports.example.com/v2' },
			{ resetPasswordUri: 'https://reports.example.com/r2' },
		]) {
			store.getState().edit(change);
			expect(isDirty(store.getState())).toBe(true);
			store.getState().discard();
			expect(isDirty(store.getState())).toBe(false);
		}
	});

	it('starts from what the server stored after a save', () => {
		const store = createDraftStore(client);
		store.getState().edit({ name: 'Reports' });
		store.getState().commit({ ...client, name: 'Reports' });
		expect(isDirty(store.getState())).toBe(false);
		expect(store.getState().justSaved).toBe(true);
		store.getState().edit({ name: 'Other' });
		expect(store.getState().justSaved).toBe(false);
	});

	it('does not share edits between two stores', () => {
		const [one, two] = [createDraftStore(client), createDraftStore(client)];
		one.getState().edit({ name: 'Changed' });
		expect(two.getState().values.name).toBe('Partner reports');
	});

	it('can be saved exactly when admin-api would accept it', () => {
		for (const [change, expected] of [
			[{}, true],
			[{ name: ' ' }, false],
			[{ verifyEmailUri: '' }, false],
			[{ resetPasswordUri: 'http://reports.example.com/reset' }, false],
		] as const) {
			const store = createDraftStore(client);
			store.getState().edit(change);
			expect(canSave(store.getState())).toBe(expected);
			expect(clientUpdateRequest.safeParse(store.getState().values).success).toBe(expected);
		}
	});

	it('an application from before it needed its pages cannot be saved without them', () => {
		const old = createDraftStore({ ...client, verifyEmailUri: null, resetPasswordUri: null });
		expect(isDirty(old.getState())).toBe(false);
		expect(canSave(old.getState())).toBe(false);
	});
});
