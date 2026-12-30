// SPDX-License-Identifier: Apache-2.0

/** Strongest first. */
export const ADMINISTRATOR_ROLES = ['owner', 'admin', 'viewer'] as const;
export type AdministratorRole = (typeof ADMINISTRATOR_ROLES)[number];

/** Who is signed in, for the menu and the settings. */
export interface SignedInAdministrator {
	readonly role: AdministratorRole | null;
	/** `null` when the role may not read it. */
	readonly profile: {
		readonly name: string | null;
		readonly email: string;
		readonly mfa: boolean;
		readonly lastLoginAt: string | null;
		readonly createdAt: string;
	} | null;
}
