// SPDX-License-Identifier: Apache-2.0
// Rules about what this app must not contain, checked on its source files.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfigOrThrow, loginConfig } from '@vrata/config/login';
import { describe, expect, it } from 'vitest';

const source = path.resolve(import.meta.dirname, '..');
const files = readdirSync(source, { recursive: true, encoding: 'utf8' })
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
const read = (file: string) => readFileSync(path.join(source, file), 'utf8');

describe('SEC-WEB-05: login decides nothing', () => {
	it('finds the source files', () => {
		expect(files).toContain('proxy.ts');
		expect(files.length).toBeGreaterThan(40);
	});

	it('has no Server Actions', () => {
		const actions = files.filter((file) => /['"]use server['"]/.test(read(file)));
		expect(actions).toEqual([]);
	});

	it('has route handlers only for the health check and for passing account actions to the idp', () => {
		const handlers = files.filter((file) => /(^|\/)route\.tsx?$/.test(file)).sort();
		const api = 'app/realms/[realm]/account/api';
		expect(handlers).toEqual([
			'app/healthz/route.ts',
			`${api}/password-reset/complete/route.ts`,
			`${api}/password-reset/request/route.ts`,
			`${api}/verify-email/route.ts`,
		]);
		// Nothing but one call of `accountRoute`, which gives back what the idp answers.
		for (const file of handlers.filter((name) => name.startsWith(api))) {
			const code = read(file)
				.replace(/^(\/\/.*|import .*)$/gm, '')
				.trim();
			expect(code).toMatch(/^export const POST = accountRoute\([^()]*\);$/);
		}
	});

	it('sets no cookies: sessions belong to the idp', () => {
		const writers = files.filter((file) => /set-cookie|cookies\(\)\)?\.set/i.test(read(file)));
		expect(writers).toEqual([]);
	});

	it('is configured with three addresses and no secret', () => {
		const config = loadConfigOrThrow(loginConfig, {
			env: {
				VRATA_ENV: 'test',
				VRATA_PUBLIC_AUTH_URL: 'https://auth.example.test',
				VRATA_PUBLIC_CONSOLE_URL: 'https://console.example.test',
				VRATA_IDP_INTERNAL_URL: 'http://idp:3010',
			},
		});
		expect(Object.keys(config).sort()).toEqual([
			'idpInternalUrl',
			'publicAuthUrl',
			'publicConsoleUrl',
		]);
	});
});

describe('SEC-WEB-04: what comes from outside', () => {
	it('is never written as HTML', () => {
		const raw = files.filter((file) =>
			/dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/.test(read(file)),
		);
		expect(raw).toEqual([]);
	});
});
