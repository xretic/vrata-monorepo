// SPDX-License-Identifier: Apache-2.0
// realms.settings (docs/architecture/data-model.md). Stored as JSON, parsed on every read; every
// field has a default so an empty object is a valid, closed-by-default realm.

import { z } from 'zod';

/** Languages of the e-mails, the same as of the pages (`@vrata/ui`). May grow, never shrink: realms keep theirs. */
export const LOCALES = [
	'en',
	'cs',
	'de',
	'es',
	'fr',
	'id',
	'it',
	'nl',
	'pl',
	'pt',
	'ro',
	'vi',
	'tr',
	'ru',
	'uk',
	'ar',
	'hi',
	'zh',
	'ja',
	'ko',
] as const;
export type Locale = (typeof LOCALES)[number];

/** 14 days: nothing that belongs to a sign-in is kept longer (DEFAULT_TTL in the idp). */
const sessionMinutes = z
	.int()
	.min(5)
	.max(14 * 24 * 60);

/**
 * SEC-SESS-05: how long a sign-in lasts, without use and at most. Sessions and refresh tokens end with
 * it. Without this a session ends after 14 days, and a refresh token with its grant.
 */
export const sessionLimits = z
	.strictObject({ idleMinutes: sessionMinutes, absoluteMinutes: sessionMinutes })
	.refine(({ idleMinutes, absoluteMinutes }) => idleMinutes <= absoluteMinutes, {
		error: 'idleMinutes must not be more than absoluteMinutes',
	})
	.meta({
		description:
			'How long a sign-in lasts, without use and at most, from 5 minutes to 14 days. Refresh tokens end with it. When left out a session lasts 14 days, and refresh tokens are not tied to it.',
	});

export const realmSettings = z.strictObject({
	/** Language of the e-mails; users have no language of their own yet. */
	locale: z.enum(LOCALES).default('en'),
	registration: z
		.strictObject({ enabled: z.boolean().default(false) })
		.default({ enabled: false }),
	password: z
		.strictObject({
			/** SEC-AUTH-02: 15 by default; 8–14 only when MFA is required (checked in @vrata/domain). */
			minLength: z.int().min(8).max(128).optional(),
		})
		.default({}),
	mfa: z.strictObject({ required: z.boolean().default(false) }).default({ required: false }),
	session: sessionLimits.optional(),
});
export type RealmSettings = z.infer<typeof realmSettings>;
