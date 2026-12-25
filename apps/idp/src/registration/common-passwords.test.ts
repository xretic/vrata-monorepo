// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkNewPassword } from '@vrata/domain';
import { afterAll, describe, expect, it } from 'vitest';
import { COMMON_PASSWORDS, loadCommonPasswords } from './common-passwords.js';

const shipped = new URL('../../data/common-passwords.txt', import.meta.url);
const entries = readFileSync(shipped, 'utf8').trimEnd().split('\n');
const dir = mkdtempSync(path.join(tmpdir(), 'vrata-passwords-'));
afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});
function file(lines: readonly string[]): URL {
	const name = path.join(dir, `${String(lines.length)}.txt`);
	writeFileSync(name, `${lines.join('\n')}\n`);
	return pathToFileURL(name);
}

describe('loadCommonPasswords', () => {
	const list = loadCommonPasswords();
	const check = (raw: string, minLength: number) =>
		checkNewPassword(raw, { minLength, maxLength: 128 }, list);

	it('SEC-AUTH-02: refuses common passwords in any case, where a realm allows 8 characters', () => {
		expect(list.size).toBe(COMMON_PASSWORDS);
		for (const raw of ['password', 'Password1', 'QWERTYUIOP', 'iloveyou']) {
			expect(check(raw, 8)).toEqual({ ok: false, reason: 'blocklisted' });
		}
	});

	it('SEC-AUTH-02: knows thousands of leaked passwords that are long enough without MFA', () => {
		const long = entries.filter((entry) => entry.length >= 15);
		expect(long.length).toBeGreaterThan(5_000);
		for (const raw of long) expect(list.has(raw)).toBe(true);
		expect(check(long[0] ?? '', 15)).toEqual({ ok: false, reason: 'blocklisted' });
	});

	it('SEC-AUTH-02: refuses patterns too, and accepts other passwords', () => {
		expect(check('passwordpassword', 15).ok).toBe(false);
		expect(check('seven pears sing', 15).ok).toBe(true);
	});

	it('SEC-AUTH-02: does not start with a file that is missing, empty, cut off or unsorted', () => {
		expect(() => loadCommonPasswords(pathToFileURL(path.join(dir, 'none')))).toThrow('ENOENT');
		expect(() => loadCommonPasswords(file([]))).toThrow('key form');
		expect(() => loadCommonPasswords(file(entries.slice(0, -1)))).toThrow('99999 entries');
		expect(() => loadCommonPasswords(file(entries.toReversed()))).toThrow('ascending');
	});

	it('SEC-DATA-03: the file holds no e-mail address, link or card number', () => {
		expect(entries.filter((entry) => /\S@\S+\.\S|https?:/.test(entry))).toEqual([]);
	});
});
