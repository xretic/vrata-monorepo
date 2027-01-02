// SPDX-License-Identifier: Apache-2.0
import type { RealmResponse, RoleLabel, RolePermission } from '@vrata/contracts/admin';

/** Strongest first. */
export const ADMINISTRATOR_ROLES = ['owner', 'admin', 'viewer'] as const;
export type AdministratorRole = (typeof ADMINISTRATOR_ROLES)[number];

/** What the person may do in an organization. It only hides buttons; admin-api decides. */
export type Right = RolePermission | 'manage_admins';

/** An organization as its pages need it. */
export interface OpenRealm {
	readonly slug: string;
	readonly displayName: string;
	readonly avatar: string | null;
	/** As a member, from the strongest; `null` for an operator who is not one. */
	readonly roles: readonly RoleLabel[] | null;
	/** Changes are among them only after a sign-in with a second factor. */
	readonly rights: readonly Right[];
	/** What they may put into a role. An operator who is also in the team may do more than they can pass on. */
	readonly rolePermissions: readonly string[];
	readonly locale: RealmResponse['locale'];
	readonly registrationEnabled: boolean;
}

export const may = (realm: Pick<OpenRealm, 'rights'>, right: Right): boolean =>
	realm.rights.includes(right);

/** Who is signed in, for the menu and the settings. */
export interface SignedInAdministrator {
	/** As an operator of Vrata, for every organization. */
	readonly role: AdministratorRole | null;
	/** `null` when the account cannot be read. */
	readonly profile: {
		readonly name: string | null;
		readonly avatar: string | null;
		readonly email: string;
		readonly mfa: boolean;
		readonly lastLoginAt: string | null;
		readonly createdAt: string;
	} | null;
}
