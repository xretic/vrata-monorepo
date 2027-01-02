// SPDX-License-Identifier: Apache-2.0
// admin-api v1 contracts (B1.20, ADR-0016): request bodies, query strings and responses. Changes
// are additive only; enum-like fields documented as "may grow" can gain values.

import { z } from 'zod';
import { LOCALES, sessionLimits } from './realm-settings.js';
import { storable } from './text.js';
import { pageUri } from './uri.js';

export { pageUri };

const MAX_PAGE = 100;

/**
 * PostgreSQL takes an ID in capital letters for the same one, and a comparison in our code would not: there is one
 * spelling behind this line (SEC-ORG-04).
 */
const uuid = z.uuid().toLowerCase();

/** Path parameters. */
export const realmSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
export const clientIdParam = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/);
export const userIdParam = uuid;

const MAX_BIGINT = '9223372036854775807';

const limit = z.coerce.number().int().min(1).max(MAX_PAGE).default(50);

/**
 * A picture as `{realm}/{name}`, to read at `/v1/avatars/{realm}/{name}`; null when there is none. Every new picture
 * has a new name.
 */
const avatar = z.string().nullable();

/** PUT …/avatar: a PNG, JPEG or WebP file of at most 45 000 bytes and 1024 pixels a side, in base64. */
export const avatarUploadRequest = z.strictObject({ image: z.base64().min(1).max(60_000) });
export type AvatarUploadRequest = z.infer<typeof avatarUploadRequest>;
export const avatarResponse = z.strictObject({ avatar });
export type AvatarResponse = z.infer<typeof avatarResponse>;

const emailAddress = storable(z.string().trim().max(254)).pipe(z.email());

const siteFields = {
	name: storable(z.string().trim().min(1).max(100)),
	/**
	 * SEC-API-06: the pages of the site that links in e-mails lead to. Whoever has such a page gets the one-time
	 * tokens of the users who open it.
	 */
	verifyEmailUri: pageUri,
	resetPasswordUri: pageUri,
};

/** PUT …/clients/{clientId}: what is left out stays (see `userUpdateRequest`). */
export const clientUpdateRequest = z.strictObject(siteFields).partial();
export type ClientUpdateRequest = z.infer<typeof clientUpdateRequest>;

export const clientCreateRequest = z.strictObject({ clientId: clientIdParam, ...siteFields });
export type ClientCreateRequest = z.infer<typeof clientCreateRequest>;

/** An application: the backend of a site, which signs users in through the API (ADR-0023). */
export const clientResponse = z.strictObject({
	clientId: z.string(),
	name: z.string(),
	/** Null for the client of the console, which has pages of its own for this. */
	verifyEmailUri: z.string().nullable(),
	resetPasswordUri: z.string().nullable(),
	avatar,
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type ClientResponse = z.infer<typeof clientResponse>;

/** The only responses that ever carry a client secret; it cannot be read again. */
export const clientCreatedResponse = z.strictObject({
	client: clientResponse,
	clientSecret: z.string(),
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

/**
 * The name stands in the subject of e-mails that a site sends to strangers. So it is no address, which mail
 * programs turn into a link, and not our own name. "Vrata Novák" is fine, the word means a gate in Czech. This
 * stops the easy tricks and not every one: the last line of each mail says which site it is from.
 */
const ADDRESS = /[/\\@]|[\p{L}\p{N}-][.\u3002]\p{L}{2,}|\d+\.\d+\.\d+\.\d+/u;
const OUR_NAME =
	/^vrata(accounts?|admin|administration|administrator|console|idp|login|mail|security|service|support|team)*$/;
/** Letters of two alphabets in one word look like one of them: "Vrаta" with a Cyrillic "а". */
const MIXED =
	/\p{Script=Latin}[\p{L}\p{M}]*[\p{Script=Cyrillic}\p{Script=Greek}]|[\p{Script=Cyrillic}\p{Script=Greek}][\p{L}\p{M}]*\p{Script=Latin}/u;
const isMisleading = (name: string): boolean => {
	const plain = name.normalize('NFKC');
	const letters = plain.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
	return ADDRESS.test(plain) || MIXED.test(plain) || OUR_NAME.test(letters);
};
const isReservedSlug = (slug: string): boolean =>
	RESERVED_SLUGS.includes(slug) || slug.startsWith('vrata-');

/** What an owner may choose about an organization, and change later. */
const realmFields = {
	/** Shown in e-mails: it needs a character that people can see. */
	displayName: storable(z.string().trim().min(1).max(100))
		.refine((name) => VISIBLE.test(name), {
			error: 'must contain a visible character',
		})
		.refine((name) => !isMisleading(name), { error: 'an address, or a reserved name' })
		.meta({ description: 'Shown in e-mails. No web or e-mail address, and not Vrata itself.' }),
	/** Without it nobody new comes in: administrators do not create users yet. */
	registrationEnabled: z.boolean().meta({ description: 'Whether anybody may register.' }),
};

/** The slug is part of the issuer and of every token, so it never changes. */
export const realmCreateRequest = z.strictObject({
	slug: z
		.string()
		.regex(/^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/)
		.refine((slug) => !isReservedSlug(slug), { error: 'reserved slug' })
		.meta({
			description: `Permanent. Reserved: ${RESERVED_SLUGS.map((slug) => `\`${slug}\``).join(', ')}, and whatever starts with \`vrata-\`.`,
		}),
	...realmFields,
	/** Language of the e-mails. */
	locale: z.enum(LOCALES).default('en'),
	/** SEC-SESS-05. */
	session: sessionLimits.optional(),
});
export type RealmCreateRequest = z.infer<typeof realmCreateRequest>;

/** PUT /v1/realms/{realm}: what is left out stays (see `userUpdateRequest`). */
export const realmUpdateRequest = z
	.strictObject({ ...realmFields, locale: z.enum(LOCALES) })
	.partial();
export type RealmUpdateRequest = z.infer<typeof realmUpdateRequest>;

/** What a role of an organization may allow (ADR-0026). Everybody in the team may look at its applications. */
export const ROLE_PERMISSIONS = [
	'view_users',
	'view_audit',
	'manage_applications',
	'manage_users',
	/** Passwords, addresses and second factors of users: a way into their accounts. */
	'manage_credentials',
	'manage_members',
	'manage_roles',
	'manage_organization',
] as const;
export const rolePermission = z.enum(ROLE_PERMISSIONS);
export type RolePermission = z.infer<typeof rolePermission>;

/** A role that somebody has. */
export const roleLabel = z.strictObject({
	id: uuid,
	name: z.string(),
	/** `#rrggbb`. */
	color: z.string().nullable(),
	/** The one above all others; there is exactly one. */
	isOwner: z.boolean(),
});
export type RoleLabel = z.infer<typeof roleLabel>;

export const realmResponse = z.strictObject({
	slug: z.string(),
	displayName: z.string(),
	avatar,
	createdAt: z.iso.datetime(),
	/** Of the caller, from the strongest; null for an operator of Vrata who is not in the team. */
	roles: z.array(roleLabel).nullable(),
	/** Language of the e-mails. */
	locale: z.enum(LOCALES),
	registrationEnabled: z.boolean(),
	/** What the caller may do in this realm. May grow. */
	permissions: z.array(z.string()),
	/** Which of them the caller may put into a role: what an operator may do counts only for the operator. May grow. */
	rolePermissions: z.array(z.string()),
});
export type RealmResponse = z.infer<typeof realmResponse>;

export const memberResponse = z.strictObject({
	userId: uuid,
	email: z.string(),
	displayName: z.string().nullable(),
	avatar,
	/** From the strongest. */
	roles: z.array(roleLabel),
	joinedAt: z.iso.datetime(),
});
export type MemberResponse = z.infer<typeof memberResponse>;

export const memberPageQuery = z.strictObject({ limit, after: uuid.optional() });
const roleIds = z.array(uuid).max(100);
/** PUT …/members/{userId}, and …/users/{userId}/roles: all the roles that they have afterwards. */
export const rolesUpdateRequest = z.strictObject({ roles: roleIds });
export type RolesUpdateRequest = z.infer<typeof rolesUpdateRequest>;
export const memberChangedResponse = z.strictObject({ result: z.literal('done') });

export const invitationIdParam = uuid;
export const invitationCreateRequest = z.strictObject({
	email: emailAddress,
	/** ID of the role that they get. */
	role: uuid,
});
export type InvitationCreateRequest = z.infer<typeof invitationCreateRequest>;

/** An open invitation, as the owners of the organization see it. */
export const invitationResponse = z.strictObject({
	id: uuid,
	email: z.string(),
	/** Null once the role was deleted. */
	role: roleLabel.nullable(),
	createdAt: z.iso.datetime(),
	expiresAt: z.iso.datetime(),
});
export type InvitationResponse = z.infer<typeof invitationResponse>;

/** The same, as the invited person sees it. */
export const receivedInvitationResponse = z.strictObject({
	id: uuid,
	realm: z.strictObject({ slug: z.string(), displayName: z.string() }),
	role: roleLabel,
	/** E-mail address of who sent it; null when that account is gone. */
	invitedBy: z.string().nullable(),
	expiresAt: z.iso.datetime(),
});
export type ReceivedInvitationResponse = z.infer<typeof receivedInvitationResponse>;
export const invitationAnsweredResponse = z.strictObject({ realm: z.string() });

export const roleIdParam = uuid;
const roleFields = {
	name: storable(z.string().trim().min(1).max(50)).refine((name) => VISIBLE.test(name), {
		error: 'must contain a visible character',
	}),
	color: z
		.string()
		.regex(/^#[0-9a-f]{6}$/)
		.nullable(),
};
const permissionList = z.array(rolePermission).max(ROLE_PERMISSIONS.length);
export const roleCreateRequest = z.strictObject({
	kind: z.enum(['role', 'group']),
	...roleFields,
	/** Empty for a group. */
	permissions: permissionList,
});
export type RoleCreateRequest = z.infer<typeof roleCreateRequest>;
/**
 * PUT …/roles/{roleId}: what is left out stays. Permissions come one by one and not as a list, which would put back one
 * that somebody else has just taken away.
 */
export const roleUpdateRequest = z
	.strictObject({ ...roleFields, grant: permissionList, revoke: permissionList })
	.partial()
	.refine(({ grant = [], revoke = [] }) => !grant.some((one) => revoke.includes(one)), {
		error: 'a permission cannot be granted and revoked at once',
	});
export type RoleUpdateRequest = z.infer<typeof roleUpdateRequest>;
/** PUT …/role-order: every role and group, from the strongest, with what each is inside of. */
export const roleOrderRequest = z.strictObject({
	/** The one that was moved, for the audit log. */
	moved: uuid,
	roles: z
		.array(z.strictObject({ id: uuid, parentId: uuid.nullable() }))
		.min(1)
		.max(100),
});
export type RoleOrderRequest = z.infer<typeof roleOrderRequest>;

/** What the answer is for: `below` and `grantable` can differ between the team and the users of the sites. */
export const roleListQuery = z.strictObject({ about: z.enum(['team', 'users']).default('team') });
export type RoleListQuery = z.infer<typeof roleListQuery>;

/** A role of an organization, or a group of roles. */
export const roleResponse = roleLabel.extend({
	kind: z.enum(['role', 'group']),
	/** The role or group that it is inside of. A role includes the permissions of what is inside it. */
	parentId: uuid.nullable(),
	/** Given to the role itself. May grow. */
	permissions: z.array(z.string()),
	/** How many people of the team, and users, have it directly. */
	members: z.int().min(0),
	users: z.int().min(0),
	/** It stands below the caller. */
	below: z.boolean(),
	/** The caller may give it to somebody. */
	grantable: z.boolean(),
});
export type RoleResponse = z.infer<typeof roleResponse>;
export const roleChangedResponse = z.strictObject({ id: uuid });

export const realmPageQuery = z.strictObject({ limit, after: realmSlug.optional() });

export const userSearchQuery = z.strictObject({
	limit,
	after: uuid.optional(),
	/** Prefix of the e-mail address, case-insensitive. */
	email: storable(z.string().trim().min(1).max(254)).optional(),
});

export const userResponse = z.strictObject({
	id: uuid,
	email: z.string(),
	emailVerified: z.boolean(),
	displayName: z.string().nullable(),
	avatar,
	/** May grow. */
	status: z.enum(['active', 'disabled']),
	createdAt: z.iso.datetime(),
	lastLoginAt: z.iso.datetime().nullable(),
});
export const userDetailsResponse = userResponse.extend({
	hasPassword: z.boolean(),
	mfa: z.boolean(),
	/** Of the organization, from the strongest. The site gets them as the claim `roles`. */
	roles: z.array(roleLabel),
});

const personName = storable(z.string().trim().min(1).max(100)).refine(
	(name) => VISIBLE.test(name),
	{
		error: 'must contain a visible character',
	},
);
/**
 * PUT …/users/{userId}. Another address, or whether it counts, takes `manage_credentials`. Without both fields the address
 * stays as it is now: a page that was open for a while must not bring back one that somebody has replaced.
 */
export const userUpdateRequest = z
	.strictObject({
		displayName: personName.nullable(),
		email: emailAddress.optional().meta({ description: 'Only together with `emailVerified`.' }),
		/**
		 * True: the administrator vouches for it. False: it counts as unconfirmed until the user resets the password
		 * through that address; no mail is sent, because nobody knows which site it should lead to.
		 */
		emailVerified: z
			.boolean()
			.optional()
			.meta({ description: 'Only together with `email`: it is about that address.' }),
	})
	.refine((input) => (input.email === undefined) === (input.emailVerified === undefined), {
		error: 'email and emailVerified belong together',
	});
export type UserUpdateRequest = z.infer<typeof userUpdateRequest>;
/** PUT …/users/{userId}/password. The rules for passwords are checked on the server (SEC-AUTH-02). */
export const userPasswordRequest = z.strictObject({ password: z.string().min(1).max(4_096) });
/** 422: too short, too long or one of the common passwords. */
export const weakPasswordResponse = z.strictObject({ error: z.literal('weak_password') });
/** PUT /v1/me: the caller's own name. */
export const ownProfileRequest = z.strictObject({ displayName: personName.nullable() });
export type OwnProfileRequest = z.infer<typeof ownProfileRequest>;
export const userCommandResponse = z.strictObject({
	/** Sessions, grants and tokens removed. */
	revoked: z.int().min(0),
});

/** The log has UUIDs in small letters; other IDs stay as they are. */
const loggedId = storable(z.string().max(200)).overwrite((id) =>
	uuid.safeParse(id).success ? id.toLowerCase() : id,
);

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
	targetId: loggedId.optional(),
	actorId: loggedId.optional(),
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
	/**
	 * As an operator, in every realm; and `create_realms`, for whoever may do that: operators, and
	 * everybody with a confirmed address where registration is open. May grow.
	 */
	permissions: z.array(z.string()),
	/** Whether the token shows a second factor, which writes need. */
	mfa: z.boolean(),
	/** The caller's own account; members may not read the users of the `system` realm. */
	account: userDetailsResponse.nullable(),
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
