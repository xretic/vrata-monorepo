// SPDX-License-Identifier: Apache-2.0
// admin-api v1 contracts (B1.20, ADR-0016): request bodies, query strings and responses. Changes
// are additive only; enum-like fields documented as "may grow" can gain values.

import { z } from 'zod';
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
    if (issue !== undefined) ctx.addIssue({ code: 'custom', message: issue, path: ['grantTypes'] });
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
  redirectUris: z.array(z.string()),
  postLogoutRedirectUris: z.array(z.string()),
  grantTypes: z.array(z.string()),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ClientResponse = z.infer<typeof clientResponse>;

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
