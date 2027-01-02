// SPDX-License-Identifier: Apache-2.0
// Domain event catalog v1 (ADR-0017). Names are `<entity>.<past-tense verb>`, each with an
// integer version. Payloads carry IDs and non-sensitive attributes only: never secrets, tokens,
// password material or profiles (SEC-DATA-03). Schemas are strict, so an extra field (for
// example a raw token added by mistake) is refused when the event is written.

import { z } from 'zod';

const id = z.uuid();
const userOnly = z.strictObject({ userId: id });
/**
 * `clientId`: the site that asked through the headless API. Only its name: the worker reads from the
 * client where the link goes, so an event cannot send a token anywhere (SEC-API-06).
 */
const mailForSite = userOnly.extend({ clientId: z.string().min(1).max(255).optional() });

export const SESSION_REVOKED_REASONS = ['logout', 'password_reset', 'admin', 'user'] as const;

export const EVENT_CATALOG = {
	'user.created': { version: 1, payload: userOnly },
	/** Someone tried to register an existing e-mail: the owner gets a notice, not a token. */
	'user.registration_attempted': { version: 1, payload: userOnly },
	/** The worker mints the verification token and sends the mail (ADR-0017 §4). */
	'user.verification_requested': { version: 1, payload: mailForSite },
	'user.email_verified': { version: 1, payload: userOnly },
	/** The worker mints the reset token and sends the mail. */
	'user.password_reset_requested': { version: 1, payload: mailForSite },
	'user.password_changed': { version: 1, payload: userOnly },
	/** An administrator chose it: the same mail, with limits, because nobody had to prove anything for it. */
	'user.password_assigned': { version: 1, payload: userOnly },
	/** A second factor was confirmed (B1.16): the worker sends the "MFA changed" notice. */
	'user.mfa_enrolled': { version: 1, payload: userOnly },
	/** ADR-0024: the worker tells the person, whose address is in the invitation and not here. */
	'member.invited': { version: 1, payload: z.strictObject({ invitationId: id }) },
	/** Something that the idp keeps in memory: its instances read the realm again (B1.7). */
	'realm.changed': { version: 1, payload: z.strictObject({ slug: z.string().max(63) }) },
	'session.revoked': {
		version: 1,
		payload: z.strictObject({ userId: id, reason: z.enum(SESSION_REVOKED_REASONS) }),
	},
} as const;

/**
 * Valkey pub/sub channel on which the worker passes `realm.changed` on to every idp instance (B1.7). The
 * message is the slug of the realm. A lost message is made up for by the cache time of the idp.
 */
export const REALM_CHANGED_CHANNEL = 'vrata:realm-changed';

export type EventType = keyof typeof EVENT_CATALOG;
export type EventPayload<T extends EventType> = z.infer<(typeof EVENT_CATALOG)[T]['payload']>;

/** An event as a command emits it; `id`, time and version are added by the writer. */
export type DomainEventInput = {
	[T in EventType]: { readonly type: T; readonly payload: EventPayload<T> };
}[EventType];

export const EVENT_TYPES = Object.keys(EVENT_CATALOG) as readonly EventType[];

export function isEventType(value: string): value is EventType {
	return Object.hasOwn(EVENT_CATALOG, value);
}

export type ParsedEvent =
	| { readonly ok: true; readonly event: DomainEventInput; readonly version: number }
	| { readonly ok: false; readonly reason: 'unknown_type' | 'invalid_payload' };

/** Validates an event against the catalog (on write, and again when a subscriber reads it). */
export function parseDomainEvent(type: string, payload: unknown): ParsedEvent {
	if (!isEventType(type)) return { ok: false, reason: 'unknown_type' };
	const entry = EVENT_CATALOG[type];
	const parsed = entry.payload.safeParse(payload);
	if (!parsed.success) return { ok: false, reason: 'invalid_payload' };
	return {
		ok: true,
		event: { type, payload: parsed.data } as DomainEventInput,
		version: entry.version,
	};
}
