// SPDX-License-Identifier: Apache-2.0
// admin-api v1 contracts (B1.20, ADR-0016): request bodies, query strings and responses. Changes
// are additive only; enum-like fields documented as "may grow" can gain values.

import { z } from 'zod';
import { LOCALES } from './realm-settings.js';
import { storable } from './text.js';

const MAX_PAGE = 100;

/** Path parameters. */
export const realmSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
export const clientIdParam = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/);
export const userIdParam = z.uuid();

const MAX_BIGINT = '9223372036854775807';

const limit = z.coerce.number().int().min(1).max(MAX_PAGE).default(50);

/** Printable ASCII: a URI percent-encodes everything else (RFC 3986). */
const URI_CHARACTERS = /^[\x21-\x7e]*$/;

/**
 * The URL parser also takes `https:host/cb` and `https:///host/cb`. A browser that gets such a
 * string in a redirect from another https page resolves it against that page, not to `host`.
 */
const HTTPS_AUTHORITY = /^https:\/\/[^/]/i;

/**
 * SEC-PROT-03: redirect URIs are compared as exact strings by oidc-provider. Here they must be
 * absolute `https:` URLs without fragment, credentials or wildcard. Loopback `http:` and native
 * custom schemes need a realm "development" flag (not in Phase 1), so they are refused.
 */
export const redirectUri = z
	.string()
	.max(2048)
	.refine(
		(value) => {
			if (value.includes('*')) return false;
			// The URL parser drops tabs, newlines and outer spaces and reads a backslash as `/`, but the
			// stored string is what a client's redirect_uri is compared with.
			if (value.includes('\\') || !URI_CHARACTERS.test(value)) return false;
			if (!HTTPS_AUTHORITY.test(value)) return false;
			let url: URL;
			try {
				url = new URL(value);
			} catch {
				return false;
			}
			return (
				url.hash === '' &&
				!value.includes('#') &&
				url.username === '' &&
				url.password === '' &&
				url.hostname !== ''
			);
		},
		{ error: 'must be an absolute https URL without fragment, credentials or wildcard' },
	)
	.meta({ description: 'Absolute https URL without fragment, credentials or wildcard.' });

const uriList = z
	.array(redirectUri)
	.max(20)
	.refine((list) => new Set(list).size === list.length, { error: 'duplicate URI' });

/** May grow. */
export const CLIENT_GRANT_TYPES = [
	'authorization_code',
	'refresh_token',
	'client_credentials',
] as const;

const clientSpecFields = {
	name: storable(z.string().trim().min(1).max(100)),
	redirectUris: uriList,
	postLogoutRedirectUris: uriList.default([]),
	grantTypes: z
		.array(z.enum(CLIENT_GRANT_TYPES))
		.min(1)
		.refine((list) => new Set(list).size === list.length, { error: 'duplicate grant type' })
		.meta({
			description:
				'`authorization_code` needs a redirect URI; `refresh_token` needs `authorization_code`. ' +
				'`client_credentials` is refused until the server offers it.',
		}),
};

interface SpecShape {
	redirectUris: readonly string[];
	grantTypes: readonly (typeof CLIENT_GRANT_TYPES)[number][];
}

function specIssues(spec: SpecShape): string | undefined {
	const code = spec.grantTypes.includes('authorization_code');
	if (code && spec.redirectUris.length === 0) return 'authorization_code needs a redirect URI';
	if (spec.grantTypes.includes('refresh_token') && !code) {
		return 'refresh_token needs authorization_code';
	}
	return undefined;
}

export const clientUpdateRequest = z.strictObject(clientSpecFields).superRefine((spec, ctx) => {
	const issue = specIssues(spec);
	if (issue !== undefined) ctx.addIssue({ code: 'custom', message: issue, path: ['grantTypes'] });
});
export type ClientUpdateRequest = z.infer<typeof clientUpdateRequest>;

export const clientCreateRequest = z
	.strictObject({
		...clientSpecFields,
		clientId: clientIdParam,
		/** `confidential` clients get a secret, shown once; `public` clients use PKCE only. */
		type: z.enum(['confidential', 'public']),
		/** First-party clients skip the consent screen. */
		firstParty: z.boolean().default(false),
	})
	.superRefine((spec, ctx) => {
		const issue = specIssues(spec);
		if (issue !== undefined)
			ctx.addIssue({ code: 'custom', message: issue, path: ['grantTypes'] });
		if (spec.type === 'public' && spec.grantTypes.includes('client_credentials')) {
			ctx.addIssue({
				code: 'custom',
				message: 'client_credentials needs a confidential client',
				path: ['grantTypes'],
			});
		}
	});
export type ClientCreateRequest = z.infer<typeof clientCreateRequest>;

export const clientResponse = z.strictObject({
	clientId: z.string(),
	name: z.string(),
	type: z.enum(['confidential', 'public']),
	firstParty: z.boolean(),
	/** May call the headless sign-in API (ADR-0022). */
	headless: z.boolean(),
	redirectUris: z.array(z.string()),
	postLogoutRedirectUris: z.array(z.string()),
	grantTypes: z.array(z.string()),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type ClientResponse = z.infer<typeof clientResponse>;

/**
 * PUT …/clients/{clientId}/headless (SEC-API-02). A call of its own, so that saving a client never
 * changes it by accident.
 */
export const clientHeadlessRequest = z.strictObject({ enabled: z.boolean() });

/** The only responses that ever carry a client secret; it cannot be read again. */
export const clientCreatedResponse = z.strictObject({
	client: clientResponse,
	clientSecret: z.string().optional(),
});
export const clientSecretResponse = z.strictObject({ clientSecret: z.string() });

export const pageQuery = z.strictObject({
	limit,
	after: storable(z.string().max(64)).optional(),
});

/**
 * Slugs nobody may create. `system` belongs to the administrators and only the bootstrap CLI makes
 * it, with MFA required; the others would look like it, or like Vrata itself, to a user.
 */
const RESERVED_SLUGS: readonly string[] = ['system', 'master', 'admin', 'vrata'];

/**
 * Something that people can see. Not only spaces and control characters look like nothing: some
 * letters and symbols do too (U+3164, U+2800), and so does a combining mark without its letter.
 */
const VISIBLE = /[^\p{C}\p{Z}\p{M}\p{Default_Ignorable_Code_Point}\u2800]/u;

/** The slug is part of the issuer and of every token, so it never changes. */
export const realmCreateRequest = z.strictObject({
	slug: z
		.string()
		.regex(/^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/)
		.refine((slug) => !RESERVED_SLUGS.includes(slug), { error: 'reserved slug' })
		.meta({
			description: `Permanent. Reserved: ${RESERVED_SLUGS.map((slug) => `\`${slug}\``).join(', ')}.`,
		}),
	/** Shown in e-mails, and cannot be changed yet: it needs a character that people can see. */
	displayName: storable(z.string().trim().min(1).max(100)).refine((name) => VISIBLE.test(name), {
		error: 'must contain a visible character',
	}),
	/** Language of the e-mails. */
	locale: z.enum(LOCALES).default('en'),
	/**
	 * Whether anybody may register. No default: until settings can be edited (B3.1) registration is
	 * the only way to get users, so an organization closed by accident would stay empty for good.
	 */
	registrationEnabled: z.boolean().meta({
		description:
			'Whether anybody may register. Permanent for now; without it the organization gets no users.',
	}),
});
export type RealmCreateRequest = z.infer<typeof realmCreateRequest>;

export const realmResponse = z.strictObject({
	slug: z.string(),
	displayName: z.string(),
	createdAt: z.iso.datetime(),
});

export const realmPageQuery = z.strictObject({ limit, after: realmSlug.optional() });

export const userSearchQuery = z.strictObject({
	limit,
	after: z.uuid().optional(),
	/** Prefix of the e-mail address, case-insensitive. */
	email: storable(z.string().trim().min(1).max(254)).optional(),
});

export const userResponse = z.strictObject({
	id: z.uuid(),
	email: z.string(),
	emailVerified: z.boolean(),
	displayName: z.string().nullable(),
	/** May grow. */
	status: z.enum(['active', 'disabled']),
	createdAt: z.iso.datetime(),
	lastLoginAt: z.iso.datetime().nullable(),
});
export const userDetailsResponse = userResponse.extend({
	hasPassword: z.boolean(),
	mfa: z.boolean(),
});
export const userCommandResponse = z.strictObject({
	/** Sessions, grants and tokens removed. */
	revoked: z.int().min(0),
});

export const auditQuery = z.strictObject({
	limit,
	/** Id of the last event of the previous page (newest first). */
	before: z
		.string()
		.regex(/^[1-9][0-9]{0,18}$/)
		.refine((id) => id.length < MAX_BIGINT.length || id <= MAX_BIGINT, {
			error: 'must fit a 64-bit id',
		})
		.optional(),
	action: storable(z.string().max(100)).optional(),
	targetType: storable(z.string().max(50)).optional(),
	targetId: storable(z.string().max(200)).optional(),
	actorId: storable(z.string().max(200)).optional(),
});

export const auditEventResponse = z.strictObject({
	id: z.string(),
	occurredAt: z.iso.datetime(),
	actorType: z.string(),
	actorId: z.string().nullable(),
	action: z.string(),
	targetType: z.string().nullable(),
	targetId: z.string().nullable(),
	ip: z.string().nullable(),
	userAgent: z.string().nullable(),
	requestId: z.string().nullable(),
	outcome: z.enum(['success', 'failure']),
	details: z.unknown(),
});

/** A page of items; `next` is the cursor for the following page, or null at the end. */
export function pageOf<T extends z.ZodType>(item: T) {
	return z.strictObject({ items: z.array(item), next: z.string().nullable() });
}

/** GET /v1/me: who the token belongs to and what they may do. */
export const meResponse = z.strictObject({
	sub: z.string(),
	/** May grow. */
	roles: z.array(z.string()),
	/** May grow. */
	permissions: z.array(z.string()),
	/** Whether the token shows a second factor, which writes need. */
	mfa: z.boolean(),
});
export type MeResponse = z.infer<typeof meResponse>;

/** GET /v1/capabilities (ADR-0014 §5): what this server offers, for the console to adapt. */
export const capabilitiesResponse = z.strictObject({
	apiVersion: z.literal('v1'),
	/** Feature names, may grow. */
	features: z.array(z.string()),
	license: z.strictObject({
		/** ADR-0015 states, may grow. */
		state: z.string(),
		entitlements: z.array(z.string()),
	}),
	extensions: z.strictObject({ active: z.array(z.string()), inactive: z.array(z.string()) }),
});
export type CapabilitiesResponse = z.infer<typeof capabilitiesResponse>;
