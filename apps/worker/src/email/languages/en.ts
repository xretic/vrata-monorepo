// SPDX-License-Identifier: Apache-2.0
import type { Language } from '../language.js';

export const en: Language = {
	fallback: 'If the button does not work, copy this link into your browser:',
	fromSite: (realm, slug) =>
		`Vrata sent this e-mail for “${realm}” (${slug}), a site that keeps its accounts here.`,
	fromConsole: 'This e-mail is from the Vrata console.',
	messages: {
		verify_email: ({ realm }) => ({
			subject: `Confirm your e-mail address for ${realm}`,
			paragraphs: [
				`Somebody created an account at ${realm} with this e-mail address. If it was you, confirm the address.`,
				'The link works once and expires after 24 hours.',
			],
			action: 'Confirm address',
			closing: 'If it was not you, ignore this e-mail and do not open the link.',
		}),
		reset_password: ({ realm }) => ({
			subject: `Reset your password for ${realm}`,
			paragraphs: [
				`Somebody asked to reset the password of your account at ${realm}. If it was you, choose a new password.`,
				'The link works once and expires after 30 minutes. If you asked several times, only the newest link works.',
			],
			action: 'Choose a new password',
			closing: 'If it was not you, ignore this e-mail. Your password stays the same.',
		}),
		registration_attempted: ({ realm }) => ({
			subject: `You already have an account at ${realm}`,
			paragraphs: [
				`Somebody tried to create an account at ${realm} with this e-mail address, but there already is one.`,
				'If it was you, sign in with your password. If you forgot it, use the link for a forgotten password on the sign-in page.',
			],
			closing: 'If it was not you, you do not need to do anything.',
		}),
		password_changed: ({ realm, when }) => ({
			subject: `Your password for ${realm} was changed`,
			paragraphs: [
				`The password of your account at ${realm} was changed on ${when}. You were signed out everywhere.`,
			],
			closing: `If it was not you, reset your password now and tell the administrator of ${realm}.`,
		}),
		mfa_enrolled: ({ realm, when }) => ({
			subject: `Two-step sign-in is on for ${realm}`,
			paragraphs: [
				`An authenticator app was added to your account at ${realm} on ${when}. From now on, signing in needs a code from it.`,
			],
			closing: `If it was not you, reset your password now and tell the administrator of ${realm}.`,
		}),
		invitation: ({ realm, inviter = 'Somebody' }) => ({
			subject: `You are invited to ${realm}`,
			paragraphs: [
				`${inviter} invites you to work in the organization “${realm}” in the Vrata console.`,
				'Sign in or create an account with this e-mail address, then accept the invitation. It is valid for 7 days.',
			],
			action: 'Open the console',
			closing:
				'If you do not know who this is, ignore this e-mail. Nothing happens without you.',
		}),
	},
};
