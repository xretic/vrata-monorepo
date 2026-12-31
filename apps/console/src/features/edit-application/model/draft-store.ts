// SPDX-License-Identifier: Apache-2.0
// Unsaved edits of one application. Several parts of the page share them: the form, the address
// check, the preview and the save bar. One store per open page, never persisted (ADR-0021).
import type { ClientResponse } from '@vrata/contracts/admin';
import { createStore } from 'zustand/vanilla';

/** The most that admin-api takes (`clientUpdateRequest`). */
const MAX_URIS = 20;

interface DraftUri {
	/** Stays the same while the address is typed; React needs it for the list. */
	readonly key: number;
	readonly value: string;
}

export interface DraftState {
	readonly saved: ClientResponse;
	readonly name: string;
	readonly uris: readonly DraftUri[];
	/** The last save went through and nothing was edited since. */
	readonly justSaved: boolean;
	readonly setName: (name: string) => void;
	readonly setUri: (key: number, value: string) => void;
	readonly addUri: (value: string) => void;
	readonly removeUri: (key: number) => void;
	readonly discard: () => void;
	/** Takes what the server stored as the new starting point. */
	readonly commit: (client: ClientResponse) => void;
}

function draftOf(client: ClientResponse) {
	return {
		saved: client,
		name: client.name,
		uris: client.redirectUris.map((value, key): DraftUri => ({ key, value })),
	};
}

export function createDraftStore(client: ClientResponse) {
	return createStore<DraftState>()((set) => {
		const edit = (change: (state: DraftState) => Partial<DraftState>) => {
			set((state) => ({ ...change(state), justSaved: false }));
		};
		return {
			...draftOf(client),
			justSaved: false,
			setName: (name) => {
				edit(() => ({ name }));
			},
			setUri: (key, value) => {
				edit(({ uris }) => ({
					uris: uris.map((uri) => (uri.key === key ? { key, value } : uri)),
				}));
			},
			addUri: (value) => {
				edit(({ uris }) => {
					const key = Math.max(-1, ...uris.map((uri) => uri.key)) + 1;
					return { uris: [...uris, { key, value }] };
				});
			},
			removeUri: (key) => {
				edit(({ uris }) => ({ uris: uris.filter((uri) => uri.key !== key) }));
			},
			discard: () => {
				edit(({ saved }) => draftOf(saved));
			},
			commit: (stored) => {
				set({ ...draftOf(stored), justSaved: true });
			},
		};
	});
}
export type DraftStore = ReturnType<typeof createDraftStore>;

export function isDirty({ saved, name, uris }: DraftState): boolean {
	return (
		name !== saved.name ||
		uris.length !== saved.redirectUris.length ||
		uris.some(({ value }, index) => value !== saved.redirectUris[index])
	);
}

/** No other address can be added: the server would refuse to save it. */
export function isFull({ uris }: Pick<DraftState, 'uris'>): boolean {
	return uris.length >= MAX_URIS;
}
