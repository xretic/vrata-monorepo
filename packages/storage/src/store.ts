// SPDX-License-Identifier: Apache-2.0
// What the services know about the storage. Keys are made by our code, never by a request.

export interface ObjectStore {
	/** Replaces what is there. */
	put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
	/** Undefined when there is no such object. */
	get(key: string): Promise<Uint8Array | undefined>;
	/** Deleting what is not there is no error. */
	delete(key: string): Promise<void>;
	close(): Promise<void>;
}

/** Says which store and what went wrong, never a key, a URL or a credential (SEC-DATA-03). */
export class StorageError extends Error {
	constructor(
		readonly store: 'local' | 's3',
		readonly reason: string,
	) {
		super(`storage ${store}: ${reason}`);
		this.name = 'StorageError';
	}
}

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;

/**
 * SEC-FILE-02: a key is a path of plain names. No dots at the start, so nothing leads out of the folder, and no
 * character that a URL would have to escape.
 */
export function keySegments(key: string): readonly string[] {
	const segments = key.split('/');
	if (segments.length > 8 || !segments.every((segment) => SEGMENT.test(segment)))
		throw new TypeError('storage: not a valid key');
	return segments;
}
