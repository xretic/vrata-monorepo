// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { promptOf } from './prompt';

const step = (name: string, reasons: string[] = []) =>
	promptOf({
		uid: 'abc',
		prompt: { name, reasons },
		client: { clientId: 'shop' },
		params: {},
		signUp: 'invited',
	});

describe('promptOf', () => {
	it('shows the step the idp asks for', () => {
		expect(step('login')).toBe('sign-in');
		expect(step('mfa', ['mfa_required'])).toBe('code');
		expect(step('mfa', ['mfa_enrollment_required'])).toBe('authenticator');
	});

	it('cannot continue an unknown or missing step', () => {
		expect(step('select_account')).toBe('expired');
		// ADR-0023: nobody is asked, because every application with pages is ours.
		expect(step('consent')).toBe('expired');
		expect(promptOf(undefined)).toBe('expired');
	});
});
