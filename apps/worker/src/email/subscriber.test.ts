// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { randomToken } from '@vrata/crypto';
import type { EmailLinkPages, InvitationMail, MailRecipient } from '@vrata/db';
import type { DispatchedEvent } from '@vrata/extensions';
import { createLogger } from '@vrata/logger';
import { describe, expect, it } from 'vitest';
import { emailSubscriber } from './subscriber.js';
import { MailError, type OutgoingMail } from './transport.js';

const USER = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const REALM = '0190a1b2-0000-7000-8000-000000000001';
const NOW = new Date('2026-12-23T18:54:00Z');
const never = new AbortController().signal;

const event = (type: string, occurredAt = NOW, extra = {}): DispatchedEvent => ({
	id: '0190a1b2-c3d4-7e5f-8a9b-00000000000e',
	realmId: REALM,
	type,
	version: 1,
	occurredAt,
	payload: { userId: USER, ...extra },
});

interface Overrides {
	/** The limit that is used up. */
	readonly refuse?: string;
	readonly recipient?: Partial<MailRecipient> | null;
	readonly settings?: unknown;
	readonly realmName?: string;
	readonly allow?: boolean;
	readonly whileLimiting?: () => void;
	readonly error?: Error;
	/** Of the site; undefined: there is no such client in the realm. */
	readonly pages?: EmailLinkPages | undefined;
	/** `system`: the administrators, the only ones who use our own pages. */
	readonly slug?: string;
	readonly invitation?: Partial<InvitationMail> | null;
}

const PAGES = {
	verifyEmailUri: 'https://shop.example.test/verify?lang=en',
	resetPasswordUri: 'https://shop.example.test/reset',
} satisfies EmailLinkPages;

function setup(overrides: Overrides = {}) {
	const mails: OutgoingMail[] = [];
	const minted: string[] = [];
	const addressed: string[] = [];
	const asked: string[] = [];
	const keys: string[] = [];
	const counts: string[] = [];
	const looked: string[] = [];
	const log: string[] = [];
	const subscriber = emailSubscriber({
		transport: {
			send: (mail) => {
				if (overrides.error !== undefined) return Promise.reject(overrides.error);
				mails.push(mail);
				return Promise.resolve();
			},
			close: () => Promise.resolve(),
		},
		limiter: {
			allow: (kind, key) => {
				asked.push(kind);
				keys.push(key);
				overrides.whileLimiting?.();
				return Promise.resolve(kind !== overrides.refuse && (overrides.allow ?? true));
			},
		},
		metrics: {
			count: (kind, outcome) => counts.push(`${kind}:${outcome}`),
		},
		logger: createLogger({
			service: 'worker-test',
			level: 'info',
			destination: new Writable({
				write: (chunk: Buffer, _encoding, done) => {
					log.push(chunk.toString('utf8'));
					done();
				},
			}),
		}),
		publicAuthUrl: 'https://auth.example.test',
		publicConsoleUrl: 'https://console.example.test',
		findInvitation: () =>
			Promise.resolve(
				overrides.invitation === null
					? undefined
					: {
							email: 'Bob@example.test',
							invitedBy: 'ann@example.test',
							realm: {
								id: REALM,
								slug: 'acme',
								displayName: overrides.realmName ?? 'Acme',
								settings: overrides.settings ?? {},
							},
							...overrides.invitation,
						},
			),
		findRecipient: () =>
			Promise.resolve(
				overrides.recipient === null
					? undefined
					: {
							email: 'ada@example.test',
							emailVerified: false,
							addressProven: false,
							active: true,
							selfService: false,
							realm: {
								id: REALM,
								slug: overrides.slug ?? 'acme',
								displayName: overrides.realmName ?? 'Acme',
								settings: overrides.settings ?? {},
							},
							...overrides.recipient,
						},
			),
		mintToken: (_realm, to, purpose) => {
			addressed.push(to.email);
			const token = randomToken();
			minted.push(`${purpose}:${token}`);
			return Promise.resolve(token);
		},
		findLinkPages: (realm, client) => {
			looked.push(`${realm}:${client}`);
			return Promise.resolve(overrides.pages);
		},
		now: () => NOW,
	});
	return {
		keys,
		addressed,
		looked,
		subscriber,
		mails,
		minted,
		asked,
		counts,
		log: () => log.join(''),
	};
}

describe('mails with a one-time link', () => {
	it.each([
		['user.verification_requested', 'verify_email', 'verify-email'],
		['user.password_reset_requested', 'reset_password', 'reset-password'],
	])(
		'SEC-AUTH-06: %s mints a token and puts it only into the mail',
		async (type, purpose, page) => {
			const { addressed, subscriber, mails, minted, log, counts } = setup({ slug: 'system' });
			await subscriber.handle(event(type), never);
			expect(minted).toHaveLength(1);
			const token = minted[0]?.replace(`${purpose}:`, '') ?? '';
			const link = `https://auth.example.test/realms/system/account/${page}#token=${token}`;
			expect(mails).toHaveLength(1);
			expect(mails[0]?.to).toBe('ada@example.test');
			// SEC-AUTH-06: the token is good for that address only.
			expect(addressed).toEqual(['ada@example.test']);
			expect(mails[0]?.html).toContain(`href="${link}"`);
			expect(mails[0]?.text).toContain(link);
			expect(mails[0]?.subject).not.toContain(token);
			expect(log()).not.toContain(token);
			expect(counts).toEqual([`${purpose}:sent`]);
		},
	);

	it.each([
		['user.verification_requested', PAGES.verifyEmailUri],
		['user.password_reset_requested', PAGES.resetPasswordUri],
	])('SEC-API-06: %s of a site leads to the page registered for it', async (type, page) => {
		const { subscriber, mails, minted, looked, log } = setup({ pages: PAGES });
		await subscriber.handle(event(type, NOW, { clientId: 'shop' }), never);
		const token = minted[0]?.split(':')[1] ?? '';
		expect(looked).toEqual([`${REALM}:shop`]);
		expect(mails[0]?.text).toContain(`${page}#token=${token}`);
		expect(mails[0]?.html).toContain(`href="${page}#token=${token}"`);
		expect(mails[0]?.text).not.toContain('auth.example.test');
		expect(log()).not.toContain(token);
	});

	it.each([
		['the site has no pages', { verifyEmailUri: null, resetPasswordUri: null }, 'shop'],
		['only the other page is registered', { ...PAGES, resetPasswordUri: null }, 'shop'],
		['the client is gone', undefined, 'shop'],
		['the event names no site', PAGES, undefined],
	])(
		'SEC-API-06: a user of a site never gets a link to our pages: no mail when %s',
		async (_name, pages, clientId) => {
			const { subscriber, mails, minted, counts, log } = setup({ pages });
			await subscriber.handle(
				event(
					'user.password_reset_requested',
					NOW,
					clientId === undefined ? {} : { clientId },
				),
				never,
			);
			// No token either: it would void a link that was sent before.
			expect([mails, minted]).toEqual([[], []]);
			expect(counts).toEqual(['reset_password:skipped']);
			expect(log()).toContain('no page for the link');
		},
	);

	it('SEC-API-06: an address in the event is refused, and a page that is not https sends nothing', async () => {
		const evil = { resetPasswordUri: 'https://evil.example/' };
		const first = setup();
		await expect(
			first.subscriber.handle(event('user.password_reset_requested', NOW, evil), never),
		).rejects.toThrow('invalid_payload');
		const second = setup({
			pages: { ...PAGES, resetPasswordUri: 'http://shop.example.test/' },
		});
		await expect(
			second.subscriber.handle(
				event('user.password_reset_requested', NOW, { clientId: 'shop' }),
				never,
			),
		).rejects.toThrow();
		expect([...first.mails, ...second.mails]).toEqual([]);
	});

	it('a mail to an administrator never looks for a site', async () => {
		const { subscriber, looked, mails } = setup({ pages: PAGES, slug: 'system' });
		await subscriber.handle(
			event('user.verification_requested', NOW, { clientId: 'shop' }),
			never,
		);
		expect(looked).toEqual([]);
		expect(mails[0]?.text).toContain('https://auth.example.test/realms/system/');
	});

	it('SEC-DATA-03: a failure is logged without address or token, and thrown for the retry', async () => {
		const error = new MailError('resend', 'bad_status', 500);
		const { subscriber, minted, log, counts } = setup({ error, slug: 'system' });
		await expect(subscriber.handle(event('user.password_reset_requested'), never)).rejects.toBe(
			error,
		);
		expect(log()).toContain('bad_status 500');
		expect(log()).not.toContain('ada@example.test');
		expect(log()).not.toContain(minted[0]?.split(':')[1]);
		expect(counts).toEqual(['reset_password:failed']);
	});

	it('says clearly when the provider refuses the settings', async () => {
		const { subscriber, log } = setup({ error: new MailError('resend', 'bad_status', 403) });
		await expect(subscriber.handle(event('user.mfa_enrolled'), never)).rejects.toThrow();
		expect(log()).toContain('refuses the API key or the sender address');
	});

	it('SEC-AUTH-06: an attempt that comes back too late does not void the link of the next one', async () => {
		const attempt = new AbortController();
		// Valkey hangs until the relay has given up; the retry has sent its own link by then.
		const { subscriber, minted } = setup({
			whileLimiting: () => {
				attempt.abort();
			},
		});
		await expect(
			subscriber.handle(event('user.password_reset_requested'), attempt.signal),
		).rejects.toThrow();
		expect(minted).toEqual([]);
	});

	it('does not send after the relay gave up waiting', async () => {
		const { subscriber, mails } = setup({ slug: 'system' });
		const late = AbortSignal.abort();
		await expect(
			subscriber.handle(event('user.verification_requested'), late),
		).rejects.toThrow();
		expect(mails).toEqual([]);
	});
});

describe('notices', () => {
	it('SEC-AUTH-07: tells the user that the password was changed, and when', async () => {
		const { subscriber, mails, minted, asked } = setup();
		await subscriber.handle(event('user.password_changed'), never);
		expect(mails[0]?.text).toContain('23 December 2026 at 18:54 UTC');
		expect(mails[0]?.text).not.toContain('http');
		expect([minted, asked]).toEqual([[], []]);
	});

	it('SEC-AUTH-03: the owner of a taken address learns it by mail, without a link', async () => {
		const { subscriber, mails, minted } = setup({ recipient: { emailVerified: true } });
		await subscriber.handle(event('user.registration_attempted'), never);
		expect(mails[0]?.subject).toBe('You already have an account at Acme');
		expect(minted).toEqual([]);
	});

	it('does not cut a character of a long realm name in half', async () => {
		const { subscriber, mails } = setup({ realmName: `${'x'.repeat(99)}\u{1f511}\u{1f511}` });
		await subscriber.handle(event('user.password_changed'), never);
		expect(mails[0]?.subject).toContain('x\u{1f511} was');
		expect(mails[0]?.text.isWellFormed()).toBe(true);
	});

	it('writes in the language of the realm', async () => {
		const { subscriber, mails } = setup({ settings: { locale: 'ru' } });
		await subscriber.handle(event('user.mfa_enrolled'), never);
		expect(mails[0]?.html).toContain('<html lang="ru" dir="ltr">');
		expect(mails[0]?.text).toContain('23 декабря 2026');
	});

	it('keeps a realm name on one line of the subject', async () => {
		const { subscriber, mails } = setup({
			realmName: ` Acme\r\nBcc: x@evil.test\u202e ${'x'.repeat(300)}`,
		});
		await subscriber.handle(event('user.password_changed'), never);
		expect(mails[0]?.subject).toMatch(
			/^Your password for Acme Bcc: x@evil\.test x+ was changed$/,
		);
		expect(mails[0]?.subject.length).toBeLessThan(150);
	});
});

describe('no mail', () => {
	const day = 24 * 60 * 60 * 1000;
	it.each([
		['the user is gone', 'user.password_changed', { recipient: null }, NOW, 'no_user'],
		[
			'the user is disabled',
			'user.password_reset_requested',
			{ recipient: { active: false } },
			NOW,
			'user_disabled',
		],
		[
			'the address is verified already',
			'user.verification_requested',
			{ recipient: { emailVerified: true } },
			NOW,
			'already_verified',
		],
		[
			'the request is from the day before',
			'user.password_reset_requested',
			{},
			new Date(NOW.getTime() - day - 1),
			'too_old',
		],
		[
			'the user got enough of them',
			'user.registration_attempted',
			{ allow: false },
			NOW,
			'limit',
		],
	] as const)('when %s', async (_name, type, overrides, at, reason) => {
		const { subscriber, mails, minted, counts, log } = setup(overrides);
		await subscriber.handle(event(type, at), never);
		expect([mails, minted]).toEqual([[], []]);
		expect(counts[0]).toMatch(/:skipped$/);
		expect(log()).toContain(`"reason":"${reason}"`);
	});

	it('but a late notice about a changed password is still sent', async () => {
		const { subscriber, mails } = setup();
		await subscriber.handle(
			event('user.password_changed', new Date(NOW.getTime() - 3 * day)),
			never,
		);
		expect(mails[0]?.text).toContain('20 December 2026');
	});

	it('for events it does not know, or with a payload that is not valid', async () => {
		const { subscriber, mails } = setup();
		await subscriber.handle(event('user.created'), never);
		await expect(
			subscriber.handle({ ...event('user.password_changed'), payload: {} }, never),
		).rejects.toThrow('invalid_payload');
		expect(mails).toEqual([]);
	});
});

describe('invitations (ADR-0024)', () => {
	const invited = (): DispatchedEvent => ({
		...event('member.invited'),
		payload: { invitationId: USER },
	});

	it('SEC-ORG-02: say who invites, where to, and carry no token', async () => {
		const s = setup({ realmName: 'Acme\n<b>Shop</b>' });
		await s.subscriber.handle(invited(), never);
		expect(s.mails).toHaveLength(1);
		const [mail] = s.mails;
		expect(mail?.to).toBe('Bob@example.test');
		expect(mail?.subject).toBe('You are invited to Acme <b>Shop</b>');
		expect(mail?.text).toContain('ann@example.test');
		expect(mail?.text).toContain('https://console.example.test/organizations');
		expect(mail?.text).not.toContain('#');
		expect(mail?.html).not.toContain('<b>');
		expect(s.minted).toEqual([]);
		expect(s.counts).toEqual(['invitation:sent']);
	});

	it('SEC-AUTH-04: are limited per address, however it is written, and the log does not name it', async () => {
		const s = setup({ allow: false });
		await s.subscriber.handle(invited(), never);
		const other = setup({ invitation: { email: 'bob@EXAMPLE.test' } });
		await other.subscriber.handle(invited(), never);
		expect(s.mails).toEqual([]);
		expect(s.keys).toEqual(other.keys);
		expect(s.keys.join()).not.toContain('example');
		expect(s.log()).not.toContain('example.test');
		expect(s.counts).toEqual(['invitation:skipped']);
	});

	it('are not sent when withdrawn or answered in the meantime', async () => {
		const s = setup({ invitation: null });
		await s.subscriber.handle(invited(), never);
		expect(s.mails).toEqual([]);
		expect(s.asked).toEqual([]);
	});

	it('still make sense when the account of the inviter is gone', async () => {
		const s = setup({ invitation: { invitedBy: null }, settings: { locale: 'ru' } });
		await s.subscriber.handle(invited(), never);
		expect(s.mails[0]?.text).toContain('Кто-то приглашает вас');
	});
});

describe('SEC-AUTH-04: mails that a site can cause to strangers', () => {
	const registered = () => event('user.registration_attempted');

	it('are limited per address over such organizations, without the address in the key', async () => {
		const s = setup({ refuse: 'address', recipient: { selfService: true } });
		await s.subscriber.handle(registered(), never);
		expect(s.mails).toEqual([]);
		expect(s.keys.join()).not.toContain('example');
		expect(s.log()).toContain('address_limit');
	});

	it('SEC-AUTH-04: limits mails about a password that an administrator set, at an address that only they vouch for', async () => {
		const recipient = { selfService: true, emailVerified: true, addressProven: false };
		const { subscriber, mails, asked } = setup({ recipient });
		await subscriber.handle(event('user.password_assigned'), never);
		expect(asked).toEqual(['password_changed', 'realm', 'address']);
		expect(mails).toHaveLength(1);
		const refused = setup({ recipient, refuse: 'address' });
		await refused.subscriber.handle(event('user.password_assigned'), never);
		expect(refused.mails).toEqual([]);
	});

	it('cannot use up the mails of somebody who confirmed the address at another site', async () => {
		for (const recipient of [
			{ selfService: true, emailVerified: true, addressProven: true },
			{},
		]) {
			const s = setup({ refuse: 'address', recipient, pages: PAGES });
			await s.subscriber.handle(event('user.password_reset_requested'), never);
			expect(s.asked).not.toContain('address');
			expect(s.asked).toContain('reset_password');
		}
	});

	it('are limited per organization that somebody made for themselves, and the operator hears of it', async () => {
		const s = setup({ refuse: 'realm', recipient: { selfService: true } });
		await s.subscriber.handle(registered(), never);
		expect(s.mails).toEqual([]);
		expect(s.keys).toContain(REALM);
		expect(s.log()).toContain('organization is over its daily mails');
		// An operator vouches for the ones they create.
		const vouched = setup({ refuse: 'realm' });
		await vouched.subscriber.handle(registered(), never);
		expect(vouched.mails).toHaveLength(1);
	});

	it('do not count for what the user did while signed in', async () => {
		const s = setup({ allow: false, recipient: { selfService: true } });
		await s.subscriber.handle(event('user.password_changed'), never);
		expect(s.mails).toHaveLength(1);
		expect(s.asked).toEqual([]);
	});

	it('say which site they are from, and only the console signs as Vrata', async () => {
		const site = setup({ realmName: 'Vrata' });
		await site.subscriber.handle(registered(), never);
		expect(site.mails[0]?.text).toContain('for “Vrata” (acme), a site');
		const own = setup({ slug: 'system' });
		await own.subscriber.handle(registered(), never);
		expect(own.mails[0]?.text).toContain('This e-mail is from the Vrata console.');
	});
});

describe('mails of the console', () => {
	it('call it Vrata, not by the name of its realm', async () => {
		const s = setup({ slug: 'system', realmName: 'System' });
		await s.subscriber.handle(event('user.verification_requested'), never);
		expect(s.mails[0]?.subject).toBe('Confirm your e-mail address for Vrata');
	});
});
