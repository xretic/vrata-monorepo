// SPDX-License-Identifier: Apache-2.0
// Loads the list of common and leaked passwords (SEC-AUTH-02), see data/README.md.

import { readFileSync } from 'node:fs';
import { createBlocklist, withPatterns, type PasswordBlocklist } from '@vrata/domain';

/** Entries of the shipped file: with fewer, it was cut off on the way here. */
export const COMMON_PASSWORDS = 100_000;
/** The same relative path from src/ and from dist/. */
const FILE = new URL('../../data/common-passwords.txt', import.meta.url);

/**
 * The passwords nobody may choose. Throws when the file is missing, cut off or out of order: the
 * idp must not start and quietly accept every one of them.
 */
export function loadCommonPasswords(file: URL = FILE): PasswordBlocklist {
	const list = createBlocklist(readFileSync(file, 'utf8').trimEnd().split('\n'));
	if (list.size !== COMMON_PASSWORDS) {
		throw new Error(
			`common passwords: ${String(list.size)} entries instead of ${String(COMMON_PASSWORDS)}`,
		);
	}
	return withPatterns(list);
}
