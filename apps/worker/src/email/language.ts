// SPDX-License-Identifier: Apache-2.0
// What an e-mail can say (B1.17, F1.16). Only the realm's name, a time and the address of
// who invites go into a text: never the name the user typed at
// registration, which could be an advertisement addressed to somebody else's mailbox.

export type MailKind =
	| 'verify_email'
	| 'reset_password'
	| 'registration_attempted'
	| 'password_changed'
	| 'mfa_enrolled'
	| 'invitation';

interface MessageFacts {
	readonly realm: string;
	/** When it happened, written out in the language of the mail. */
	readonly when: string;
	/** Verified address of who sent the invitation; absent when that account is gone. */
	readonly inviter?: string;
}

interface Message {
	readonly subject: string;
	readonly paragraphs: readonly string[];
	/** Label of the link; the kinds that carry a one-time token have one, and the invitation. */
	readonly action?: string;
	readonly closing: string;
}

export interface Language {
	readonly fallback: string;
	/** Under every mail of a site. The slug is unique and cannot be `vrata`; the name says anything. */
	readonly fromSite: (realm: string, slug: string) => string;
	readonly fromConsole: string;
	readonly messages: Readonly<Record<MailKind, (facts: MessageFacts) => Message>>;
}
