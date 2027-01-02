// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	interactionError,
	passwordLoginRequest,
	passwordResetRequest,
	registerRequest,
	totpRequest,
} from './interaction.js';

describe('passwordLoginRequest', () => {
	it('SEC-AUTH-04: gives every spelling of an address that the database takes for one the same form', () => {
		const typed = (email: string) => passwordLoginRequest.parse({ email, password: 'x' }).email;
		expect(typed('ADMIN@Example.test')).toBe('admin@example.test');
		// PostgreSQL folds U+0130 to `i`. This must not reach it, or each such spelling has limits of its own.
		expect(typed('adm\u0130n@example.test')).toBe('admi\u0307n@example.test');
		expect(passwordResetRequest.parse({ email: '\u0130@example.test' }).email).not.toContain(
			'\u0130',
		);
	});

	it('trims the e-mail and keeps the password as typed', () => {
		expect(passwordLoginRequest.parse({ email: ' a@example.test ', password: ' pw ' })).toEqual(
			{
				email: 'a@example.test',
				password: ' pw ',
			},
		);
	});

	it.each([
		{},
		{ email: 'a@example.test' },
		{ email: '', password: 'x' },
		{ email: 'a@example.test', password: '' },
		{ email: 'a@example.test', password: 'x'.repeat(4_097) },
		{ email: 'a@example.test', password: 'x', extra: true },
	])('refuses %j', (body) => {
		expect(passwordLoginRequest.safeParse(body).success).toBe(false);
	});
});

describe('interactionError', () => {
	it('only knows the fixed codes', () => {
		expect(interactionError.safeParse({ error: 'invalid_credentials' }).success).toBe(true);
		expect(interactionError.safeParse({ error: 'user_not_found' }).success).toBe(false);
	});
});

describe('registerRequest', () => {
	it('trims the e-mail and requires a valid address', () => {
		expect(registerRequest.parse({ email: ' a@example.test ', password: 'x' })).toEqual({
			email: 'a@example.test',
			password: 'x',
		});
		expect(registerRequest.safeParse({ email: 'not-an-address', password: 'x' }).success).toBe(
			false,
		);
		expect(
			registerRequest.safeParse({ email: 'a@example.test', password: 'x', extra: 1 }).success,
		).toBe(false);
	});
});

describe('totpRequest', () => {
	it('drops spaces and bounds the length', () => {
		expect(totpRequest.parse({ code: '123 456' })).toEqual({ code: '123456' });
		expect(totpRequest.safeParse({ code: '1'.repeat(17) }).success).toBe(false);
		expect(totpRequest.safeParse({ code: 123456 }).success).toBe(false);
	});
});
