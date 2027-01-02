// SPDX-License-Identifier: Apache-2.0
// Unsaved edits of one application, shared by the fields and the save bar. One store per open page,
// never persisted (ADR-0021).
import type { ClientResponse, ClientUpdateRequest } from '@vrata/contracts/admin';
import { createStore } from 'zustand/vanilla';
import { PAGE_FIELDS, pageProblem } from '../../../entities/client';

/** What the fields hold. */
type ApplicationValues = Readonly<Record<'name' | (typeof PAGE_FIELDS)[number], string>>;

export interface DraftState {
	readonly saved: ClientResponse;
	readonly values: ApplicationValues;
	/** The last save went through and nothing was edited since. */
	readonly justSaved: boolean;
	readonly edit: (change: Partial<ApplicationValues>) => void;
	readonly discard: () => void;
	/** Takes what the server stored as the new starting point. */
	readonly commit: (client: ClientResponse) => void;
}

const valuesOf = ({
	name,
	verifyEmailUri,
	resetPasswordUri,
}: ClientResponse): ApplicationValues => ({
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

/** Only what was edited here: the rest may have been changed by somebody else since the page was opened. */
export function changesOf({ saved, values }: Draft): ClientUpdateRequest {
	const before = valuesOf(saved);
	const fields = ['name', ...PAGE_FIELDS] as const;
	return Object.fromEntries(
		fields
			.filter((field) => values[field] !== before[field])
			.map((field) => [field, values[field]]),
	);
}

export function isDirty(draft: Draft): boolean {
	return Object.keys(changesOf(draft)).length > 0;
}

export function canSave({ values }: Draft): boolean {
	return (
		values.name.trim() !== '' &&
		PAGE_FIELDS.every((page) => pageProblem(values[page]) === undefined)
	);
}
