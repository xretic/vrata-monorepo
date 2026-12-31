// SPDX-License-Identifier: Apache-2.0

/** Strongest first. */
export const ADMINISTRATOR_ROLES = ['owner', 'admin', 'viewer'] as const;
export type AdministratorRole = (typeof ADMINISTRATOR_ROLES)[number];

/** An organization as its pages need it. The rights only hide buttons; admin-api decides. */
export interface OpenRealm {
	readonly slug: string;
	readonly displayName: string;
	/** As a member; `null` for an operator who is not one. */
	readonly role: AdministratorRole | null;
	readonly canWrite: boolean;
	readonly canManageMembers: boolean;
}

/** Who is signed in, for the menu and the settings. */
export interface SignedInAdministrator {
	/** As an operator of Vrata, for every organization. */
	readonly role: AdministratorRole | null;
	/** `null` when the account cannot be read. */
	readonly profile: {
		readonly name: string | null;
		readonly email: string;
		readonly mfa: boolean;
		readonly lastLoginAt: string | null;
		readonly createdAt: string;
	} | null;
}
