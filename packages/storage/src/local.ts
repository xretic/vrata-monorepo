// SPDX-License-Identifier: Apache-2.0
// A folder on this machine: one server, or several that mount the same volume.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomToken } from '@vrata/crypto';
import { keySegments, StorageError, type ObjectStore } from './store.js';

const isMissing = (error: unknown) =>
	error instanceof Error && 'code' in error && error.code === 'ENOENT';

function failed(error: unknown): StorageError {
	// The message of a file system error contains the path; its code does not.
	const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
	return new StorageError('local', code);
}

export function localStore(directory: string): ObjectStore {
	const fileOf = (key: string) => path.join(directory, ...keySegments(key));
	return {
		async put(key, bytes) {
			const file = fileOf(key);
			const temporary = `${file}.${randomToken(16)}.tmp`;
			try {
				await mkdir(path.dirname(file), { recursive: true });
				// Whoever reads at this moment gets the old file or the new one, never half of it.
				await writeFile(temporary, bytes, { flag: 'wx', mode: 0o644 });
				await rename(temporary, file);
			} catch (error) {
				await rm(temporary, { force: true }).catch(() => undefined);
				throw failed(error);
			}
		},
		async get(key) {
			try {
				return new Uint8Array(await readFile(fileOf(key)));
			} catch (error) {
				if (isMissing(error)) return undefined;
				if (error instanceof TypeError) throw error;
				throw failed(error);
			}
		},
		async delete(key) {
			const file = fileOf(key);
			try {
				await rm(file, { force: true });
			} catch (error) {
				throw failed(error);
			}
		},
		close: () => Promise.resolve(),
	};
}
