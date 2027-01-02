// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { safeReturnPath } from './return-path.js';

describe('safeReturnPath', () => {
	it('keeps a path under an allowed prefix', () => {
		expect(safeReturnPath('/realms/default/users?x=1', ['/realms/'])).toBe(
			'/realms/default/users?x=1',
		);
	});

	it('SEC-WEB-06: keeps a single page, with its query and nothing below it', () => {
		const keep = (value: string) => safeReturnPath(value, ['/realms/'], ['/settings']);
		expect(keep('/settings?tab=1')).toBe('/settings?tab=1');
		for (const other of ['/settings/x', '/settingsx', '/settings/../auth/logout'])
			expect(keep(other)).toBeUndefined();
	});

	it.each([
		undefined,
		['/realms/a'],
		'',
		'realms/default',
		'https://evil.example/realms/',
		'//evil.example/realms/',
		'/\\evil.example/realms/',
		'/\t/evil.example/realms/',
		'/realms//evil.example',
		'/realms/../auth/logout',
		'/realms/%2e%2e/auth/logout',
		'/auth/login',
		'/realms',
		`/realms/${'a'.repeat(2_048)}`,
	])('SEC-WEB-06: refuses %j', (value) => {
		expect(safeReturnPath(value, ['/realms/'])).toBeUndefined();
	});
});
