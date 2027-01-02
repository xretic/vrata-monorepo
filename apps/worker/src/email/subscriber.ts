// SPDX-License-Identifier: Apache-2.0
// Domain events to e-mails (B1.17, ADR-0017 §4). For a mail with a one-time link the token is
// minted here, just before sending: its hash goes to the database, the token itself only into the
// mail. A failed send throws; the relay retries it later, with a new token that replaces the old.

import { parseDomainEvent, type EventType } from '@vrata/contracts/events';
import { accountLink, siteLink, type AccountLinkPage } from '@vrata/contracts/links';
import { realmSettings, type Locale } from '@vrata/contracts/realm-settings';
import { sha256 } from '@vrata/crypto';
import type { EmailLinkPages, EmailTokenPurpose, InvitationMail, MailRecipient } from '@vrata/db';
import type { DispatchedEvent, EventSubscriber } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import { PER_ADDRESS, PER_SELF_SERVICE_REALM, type MailLimiter } from './limit.js';
import { LANGUAGES, type MailKind } from './messages.js';
import type { MailMetrics } from './metrics.js';
import { renderHtml, renderText, type MailContent } from './render.js';
import { MailError, type MailTransport } from './transport.js';

interface MailRule {
	readonly kind: MailKind;
	/** Anybody can cause it without proving anything about the address, so it is limited and does not outlive its use. */
	readonly anonymous: boolean;
	readonly link?: { readonly purpose: EmailTokenPurpose; readonly page: AccountLinkPage };
}

const RULES = {
	'user.verification_requested': {
		kind: 'verify_email',
		anonymous: true,
		link: { purpose: 'verify_email', page: 'verify-email' },
	},
	'user.password_reset_requested': {
		kind: 'reset_password',
		anonymous: true,
		link: { purpose: 'reset_password', page: 'reset-password' },
	},
	'user.registration_attempted': { kind: 'registration_attempted', anonymous: true },
	'user.password_changed': { kind: 'password_changed', anonymous: false },
	'user.password_assigned': { kind: 'password_changed', anonymous: true },
	'user.mfa_enrolled': { kind: 'mfa_enrolled', anonymous: false },
} as const satisfies Partial<Record<EventType, MailRule>>;
const INVITED = 'member.invited' satisfies EventType;
type MailEvent = keyof typeof RULES | typeof INVITED;

const SITE_PAGE = {
	verify_email: 'verifyEmailUri',
	reset_password: 'resetPasswordUri',
} as const satisfies Record<EmailTokenPurpose, keyof EmailLinkPages>;

/** The realm of the administrators, whose pages are in the login app. */
const SYSTEM_REALM = 'system';

const isMailEvent = (type: string): type is MailEvent =>
	type === INVITED || Object.hasOwn(RULES, type);

/** After an outage this long nobody waits for the link they asked for. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface EmailDeps {
	readonly transport: MailTransport;
	readonly limiter: MailLimiter;
	readonly metrics: MailMetrics;
	readonly logger: Logger;
	/** VRATA_PUBLIC_AUTH_URL: the base of every link, never taken from an event. */
	readonly publicAuthUrl: string;
	/** VRATA_PUBLIC_CONSOLE_URL: where invitations are answered. */
	readonly publicConsoleUrl: string;
	findRecipient(realmId: string, userId: string): Promise<MailRecipient | undefined>;
	/** `email`: where this mail goes, or the link could reach somebody who no longer has the account. */
	mintToken(
		realmId: string,
		to: { readonly userId: string; readonly email: string },
		purpose: EmailTokenPurpose,
	): Promise<string>;
	/** Pages that an administrator registered for a site of the realm (SEC-API-06). */
	findLinkPages(realmId: string, clientId: string): Promise<EmailLinkPages | undefined>;
	/** Undefined when the invitation is not open any more. */
	findInvitation(realmId: string, invitationId: string): Promise<InvitationMail | undefined>;
	readonly now?: () => Date;
}

/** One line of ordinary text: a name with line breaks could pretend to be more than a name. */
const plainName = (name: string): string =>
	// By character: half of an emoji is not valid text, and the provider would refuse the mail.
	Array.from(name.replace(/[\p{C}\p{Z}]+/gu, ' ').trim())
		.slice(0, 100)
		.join('');

/** An address as a key: Valkey need not hold the address itself. */
const mailbox = (email: string): string =>
	Buffer.from(sha256(email.toLowerCase())).toString('base64url');

/** People know the console as Vrata; `system` is a name for operators. */
const nameOf = (realm: MailRecipient['realm']): string =>
	realm.slug === SYSTEM_REALM ? 'Vrata' : plainName(realm.displayName);

function writtenTime(at: Date, locale: Locale): string {
	const format = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
		dateStyle: 'long',
		timeStyle: 'short',
		timeZone: 'UTC',
	});
	return `${format.format(at)} UTC`;
}

export function emailSubscriber(deps: EmailDeps): EventSubscriber {
	const now = deps.now ?? (() => new Date());

	/** Why no mail is due, or undefined. */
	async function reasonToSkip(
		event: DispatchedEvent,
		rule: MailRule,
		userId: string,
		recipient: MailRecipient | undefined,
	): Promise<string | undefined> {
		if (recipient === undefined) return 'no_user';
		if (!recipient.active) return 'user_disabled';
		if (rule.kind === 'verify_email' && recipient.emailVerified) return 'already_verified';
		if (!rule.anonymous) return undefined;
		if (now().getTime() - event.occurredAt.getTime() > MAX_AGE_MS) return 'too_old';
		const { limiter } = deps;
		if (!(await limiter.allow(rule.kind, userId, event.id))) return 'limit';
		if (!recipient.selfService) return undefined;
		if (!(await limiter.allow('realm', recipient.realm.id, event.id, PER_SELF_SERVICE_REALM))) {
			// Somebody should look: it is a very busy site, or one that writes to strangers.
			deps.logger.warn(
				{ realm: recipient.realm.slug },
				'organization is over its daily mails',
			);
			return 'realm_limit';
		}
		// Only while the address never agreed to anything there: or a stranger's site could use up the
		// mails that a user of another site is waiting for.
		if (
			!recipient.addressProven &&
			!(await limiter.allow('address', mailbox(recipient.email), event.id, PER_ADDRESS))
		)
			return 'address_limit';
		return undefined;
	}

	/**
	 * SEC-API-06: the event only names the site; its registered page decides. Our own pages are for
	 * administrators only (ADR-0023), so a user of a site without a page gets no link at all.
	 */
	async function linkFor(
		{ purpose, page }: NonNullable<MailRule['link']>,
		realm: MailRecipient['realm'],
		clientId: string | undefined,
	): Promise<((token: string) => string) | undefined> {
		if (realm.slug === SYSTEM_REALM)
			return (token) =>
				accountLink(`${deps.publicAuthUrl}/realms/${realm.slug}`, page, token);
		const pages =
			clientId === undefined ? undefined : await deps.findLinkPages(realm.id, clientId);
		const registered = pages?.[SITE_PAGE[purpose]] ?? undefined;
		return registered === undefined ? undefined : (token) => siteLink(registered, token);
	}

	/** Undefined when the mail needs a link and there is no page for it. */
	async function compose(
		event: DispatchedEvent,
		rule: MailRule,
		userId: string,
		{ realm, email }: MailRecipient,
		clientId: string | undefined,
	): Promise<MailContent | undefined> {
		const { locale } = realmSettings.parse(realm.settings);
		const language = LANGUAGES[locale];
		const { action, ...message } = language.messages[rule.kind]({
			realm: nameOf(realm),
			when: writtenTime(event.occurredAt, locale),
		});
		const origin =
			realm.slug === SYSTEM_REALM
				? language.fromConsole
				: language.fromSite(nameOf(realm), realm.slug);
		const content = { ...message, origin, language: locale };
		if (rule.link === undefined || action === undefined) return content;
		const link = await linkFor(rule.link, realm, clientId);
		if (link === undefined) return undefined;
		const url = link(await deps.mintToken(realm.id, { userId, email }, rule.link.purpose));
		return { ...content, action: { label: action, url, fallback: language.fallback } };
	}

	async function deliver(event: DispatchedEvent, rule: MailRule, signal: AbortSignal) {
		const parsed = parseDomainEvent(event.type, event.payload);
		if (!parsed.ok) throw new Error(`event ${parsed.reason}`);
		const { payload } = parsed.event;
		if (!('userId' in payload)) throw new Error('event without a user');
		const { userId } = payload;
		const clientId = 'clientId' in payload ? payload.clientId : undefined;
		const recipient = await deps.findRecipient(event.realmId, userId);
		const skip = await reasonToSkip(event, rule, userId, recipient);
		if (skip !== undefined || recipient === undefined) {
			deps.logger.info({ event: event.id, mail: rule.kind, reason: skip }, 'e-mail not sent');
			deps.metrics.count(rule.kind, 'skipped');
			return;
		}
		// Out of time: the relay counted this attempt as failed and repeats it. Checked before a token is
		// minted too, because that would void the link the repeated attempt has already sent.
		signal.throwIfAborted();
		const content = await compose(event, rule, userId, recipient, clientId);
		if (content === undefined) {
			// Nothing that a repeat would change; the idp refuses such requests of a site beforehand.
			deps.logger.warn(
				{ event: event.id, mail: rule.kind, clientId },
				'no page for the link',
			);
			deps.metrics.count(rule.kind, 'skipped');
			return;
		}
		signal.throwIfAborted();
		await deps.transport.send({
			eventId: event.id,
			to: recipient.email,
			subject: content.subject,
			html: renderHtml(content),
			text: renderText(content),
		});
		deps.metrics.count(rule.kind, 'sent');
	}

	/** ADR-0024: no token. The mail only says where to look; the verified address is what counts. */
	async function deliverInvitation(event: DispatchedEvent, signal: AbortSignal) {
		const parsed = parseDomainEvent(event.type, event.payload);
		if (!parsed.ok) throw new Error(`event ${parsed.reason}`);
		if (parsed.event.type !== INVITED) throw new Error('not an invitation');
		const { invitationId } = parsed.event.payload;
		const invitation = await deps.findInvitation(event.realmId, invitationId);
		// The address may have no account, so the limit is per address, and many organizations count as one.
		if (
			invitation === undefined ||
			!(await deps.limiter.allow('invitation', mailbox(invitation.email), event.id))
		) {
			const reason = invitation === undefined ? 'not_open' : 'limit';
			deps.logger.info({ event: event.id, mail: 'invitation', reason }, 'e-mail not sent');
			deps.metrics.count('invitation', 'skipped');
			return;
		}
		signal.throwIfAborted();
		const { locale } = realmSettings.parse(invitation.realm.settings);
		const language = LANGUAGES[locale];
		const { action = '', ...message } = language.messages.invitation({
			realm: nameOf(invitation.realm),
			when: writtenTime(event.occurredAt, locale),
			...(invitation.invitedBy === null ? {} : { inviter: invitation.invitedBy }),
		});
		const url = `${deps.publicConsoleUrl}/organizations`;
		const content = {
			...message,
			origin: language.fromConsole,
			language: locale,
			action: { label: action, url, fallback: language.fallback },
		};
		await deps.transport.send({
			eventId: event.id,
			to: invitation.email,
			subject: content.subject,
			html: renderHtml(content),
			text: renderText(content),
		});
		deps.metrics.count('invitation', 'sent');
	}

	return {
		name: 'email',
		handles: [...Object.keys(RULES), INVITED],
		async handle(event, signal) {
			if (!isMailEvent(event.type)) return;
			const rule: MailRule | undefined =
				event.type === INVITED ? undefined : RULES[event.type];
			const kind = rule?.kind ?? 'invitation';
			try {
				await (rule === undefined
					? deliverInvitation(event, signal)
					: deliver(event, rule, signal));
			} catch (error) {
				deps.metrics.count(kind, 'failed');
				// The relay only counts failures, so the reason is logged here.
				const line = { err: error, event: event.id, mail: kind };
				if (error instanceof MailError && error.misconfigured) {
					deps.logger.error(
						line,
						'the e-mail provider refuses the API key or the sender address',
					);
				} else {
					deps.logger.warn(line, 'e-mail failed, it will be tried again');
				}
				throw error;
			}
		},
	};
}
