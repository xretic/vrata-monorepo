// SPDX-License-Identifier: Apache-2.0
// Unsaved edits of one application, shared by the fields and the save bar. One store per open page,
// never persisted (ADR-0021).
import type { ClientResponse, ClientUpdateRequest } from '@vrata/contracts/admin';
import { createStore } from 'zustand/vanilla';
import { PAGE_FIELDS, pageProblem } from '../../../entities/client';

export interface DraftState {
	readonly saved: ClientResponse;
	readonly values: ClientUpdateRequest;
	/** The last save went through and nothing was edited since. */
	readonly justSaved: boolean;
	readonly edit: (change: Partial<ClientUpdateRequest>) => void;
	readonly discard: () => void;
	/** Takes what the server stored as the new starting point. */
	readonly commit: (client: ClientResponse) => void;
}

const valuesOf = ({ name, verifyEmailUri, resetPasswordUri }: ClientResponse) => ({
	name,
	verifyEmailUri: verifyEmailUri ?? '',
	resetPasswordUri: resetPasswordUri ?? '',
});

export function createDraftStore(client: ClientResponse) {
	return createStore<DraftState>()((set) => ({
		saved: client,
		values: valuesOf(client),
		justSaved: false,
		edit: (change) => {
			set(({ values }) => ({ values: { ...values, ...change }, justSaved: false }));
		},
		discard: () => {
			set(({ saved }) => ({ values: valuesOf(saved), justSaved: false }));
		},
		commit: (stored) => {
			set({ saved: stored, values: valuesOf(stored), justSaved: true });
		},
	}));
}
export type DraftStore = ReturnType<typeof createDraftStore>;

type Draft = Pick<DraftState, 'saved' | 'values'>;

export function isDirty({ saved, values }: Draft): boolean {
	const before = valuesOf(saved);
	return values.name !== before.name || PAGE_FIELDS.some((page) => values[page] !== before[page]);
}

export function canSave({ values }: Draft): boolean {
	return (
		values.name.trim() !== '' &&
		PAGE_FIELDS.every((page) => pageProblem(values[page]) === undefined)
	);
}
