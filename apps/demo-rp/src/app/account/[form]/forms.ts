// SPDX-License-Identifier: Apache-2.0
interface Form {
	readonly title: string;
	readonly button: string;
	readonly asksEmail: boolean;
	readonly password: 'current-password' | 'new-password' | undefined;
}

/** Each form posts to `/api/account/{name}`. Links in e-mails lead to the ones without an e-mail field. */
export const FORMS = {
	'sign-in': {
		title: 'Sign in to the demo app',
		button: 'Sign in',
		asksEmail: true,
		password: 'current-password',
	},
	register: {
		title: 'Create an account',
		button: 'Create account',
		asksEmail: true,
		password: 'new-password',
	},
	'verify-email': {
		title: 'Confirm your email',
		button: 'Confirm email',
		asksEmail: false,
		password: 'current-password',
	},
	'forgot-password': {
		title: 'Forgot your password?',
		button: 'Send a link',
		asksEmail: true,
		password: undefined,
	},
	'reset-password': {
		title: 'Choose a new password',
		button: 'Save password',
		asksEmail: false,
		password: 'new-password',
	},
} as const satisfies Record<string, Form>;
export type FormName = keyof typeof FORMS;

export const isFormName = (name: string): name is FormName => Object.hasOwn(FORMS, name);
